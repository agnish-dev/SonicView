package com.sonicview.app;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Deterministic PCM DSP processor for ExoPlayer / Media3.
 * Handles Bass Boost (85 Hz RBJ low-shelf biquad + soft-knee headroom)
 * and 3D Spatializer (bass-anchored Mid/Side widening + damped Haas cross-feed)
 * directly in audio samples so both effects work reliably across all devices,
 * speakers, wired headsets, and Bluetooth outputs regardless of OEM AudioEffect HAL support.
 */
@OptIn(markerClass = UnstableApi.class)
public final class SonicViewDspAudioProcessor extends BaseAudioProcessor {

    private static final float BASS_FREQ_HZ = 85.0f;
    private static final float BASS_Q = 0.72f;
    private static final float MAX_BASS_GAIN_DB = 12.0f;
    private static final float SIDE_SPLIT_HZ = 160.0f;
    private static final float DAMP_CUTOFF_HZ = 5200.0f;
    private static final float DELAY_L_SEC = 0.0110f;
    private static final float DELAY_R_SEC = 0.0155f;
    private static final float EPS = 0.0005f;
    private static final float LIMITER_KNEE = 0.85f;
    private static final float LIMITER_HEADROOM = 1.0f - LIMITER_KNEE;

    private volatile boolean enabled = true;
    private volatile float targetBass = 0.0f;
    private volatile float targetVirt = 0.0f;

    private int sampleRate = 48000;
    private int channelCount = 2;
    private int encoding = C.ENCODING_PCM_16BIT;

    // Smoothed parameters (audio thread only)
    private float smoothBass = 0.0f;
    private float smoothVirt = 0.0f;
    private float smoothCoeff = 0.0014f;
    private float lastCoeffBass = -1.0f;

    // Low-shelf biquad coefficients (Direct Form I, audio thread only)
    private double b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0;
    private double[] x1 = new double[2];
    private double[] x2 = new double[2];
    private double[] y1 = new double[2];
    private double[] y2 = new double[2];

    // Spatializer state (stereo only, audio thread only)
    private float sideLowState = 0.0f;
    private float sideLowAlpha = 0.02f;
    private float dampStateL = 0.0f;
    private float dampStateR = 0.0f;
    private float dampAlpha = 0.5f;
    private float[] delayBufL = new float[1];
    private float[] delayBufR = new float[1];
    private int delayOffsetL = 1;
    private int delayOffsetR = 1;
    private int delayWriteIdx = 0;

    public void updateConfig(boolean enabled, int bassBoostPct, int virtualizerPct) {
        this.enabled = enabled;
        this.targetBass = Math.max(0.0f, Math.min(1.0f, bassBoostPct / 100.0f));
        this.targetVirt = Math.max(0.0f, Math.min(1.0f, virtualizerPct / 100.0f));
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat) throws UnhandledAudioFormatException {
        if (inputAudioFormat.channelCount < 1
                || (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT
                    && inputAudioFormat.encoding != C.ENCODING_PCM_FLOAT)) {
            return AudioFormat.NOT_SET;
        }
        sampleRate = Math.max(8000, inputAudioFormat.sampleRate);
        channelCount = inputAudioFormat.channelCount;
        encoding = inputAudioFormat.encoding;

        x1 = new double[channelCount];
        x2 = new double[channelCount];
        y1 = new double[channelCount];
        y2 = new double[channelCount];

        smoothCoeff = (float) (1.0 - Math.exp(-1.0 / (sampleRate * 0.015)));
        sideLowAlpha = (float) (1.0 - Math.exp((-2.0 * Math.PI * SIDE_SPLIT_HZ) / sampleRate));
        dampAlpha = (float) (1.0 - Math.exp((-2.0 * Math.PI * DAMP_CUTOFF_HZ) / sampleRate));

        int maxDelay = Math.max(4, (int) Math.ceil(sampleRate * 0.025f) + 2);
        delayBufL = new float[maxDelay];
        delayBufR = new float[maxDelay];
        delayOffsetL = Math.max(1, Math.min(maxDelay - 1, Math.round(sampleRate * DELAY_L_SEC)));
        delayOffsetR = Math.max(1, Math.min(maxDelay - 1, Math.round(sampleRate * DELAY_R_SEC)));
        delayWriteIdx = 0;

        lastCoeffBass = -1.0f;
        clearFilterState();
        return inputAudioFormat;
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        int remaining = inputBuffer.remaining();
        if (remaining == 0) {
            return;
        }

        float goalBass = enabled ? targetBass : 0.0f;
        float goalVirt = (enabled && channelCount == 2) ? targetVirt : 0.0f;

        // Zero-overhead passthrough when both effects are off and fully ramped down
        if (goalBass <= EPS && goalVirt <= EPS && smoothBass <= EPS && smoothVirt <= EPS) {
            smoothBass = 0.0f;
            smoothVirt = 0.0f;
            ByteBuffer out = replaceOutputBuffer(remaining);
            out.put(inputBuffer);
            out.flip();
            return;
        }

        int bytesPerSample = (encoding == C.ENCODING_PCM_FLOAT) ? 4 : 2;
        int frameSize = channelCount * bytesPerSample;
        int frameCount = remaining / frameSize;
        if (frameCount <= 0) {
            return;
        }

        ByteBuffer out = replaceOutputBuffer(frameCount * frameSize);
        ByteOrder origOrder = inputBuffer.order();
        inputBuffer.order(ByteOrder.LITTLE_ENDIAN);
        out.order(ByteOrder.LITTLE_ENDIAN);

        boolean isFloat = (encoding == C.ENCODING_PCM_FLOAT);
        int delayLen = delayBufL.length;

        for (int f = 0; f < frameCount; f++) {
            // Smooth parameter transitions to eliminate slider clicks
            smoothBass += (goalBass - smoothBass) * smoothCoeff;
            smoothVirt += (goalVirt - smoothVirt) * smoothCoeff;
            if (goalBass == 0.0f && smoothBass < EPS) smoothBass = 0.0f;
            if (goalVirt == 0.0f && smoothVirt < EPS) smoothVirt = 0.0f;

            if (Math.abs(smoothBass - lastCoeffBass) > 0.002f) {
                recomputeLowShelf(smoothBass);
                lastCoeffBass = smoothBass;
            }

            float bassHeadroom = 1.0f / (1.0f + 0.35f * smoothBass);
            float virtHeadroom = 1.0f / (1.0f + 0.16f * smoothVirt);
            float totalHeadroom = bassHeadroom * virtHeadroom;
            boolean applyBass = smoothBass > EPS;
            boolean applyVirt = (channelCount == 2 && smoothVirt > EPS);

            if (channelCount == 2) {
                float sL = isFloat ? inputBuffer.getFloat() : (inputBuffer.getShort() / 32768.0f);
                float sR = isFloat ? inputBuffer.getFloat() : (inputBuffer.getShort() / 32768.0f);

                if (applyBass) {
                    sL = (float) processLowShelf(0, sL);
                    sR = (float) processLowShelf(1, sR);
                }

                if (applyVirt) {
                    float mid = 0.5f * (sL + sR);
                    float side = 0.5f * (sL - sR);

                    // Keep low bass anchored in the center so punch stays tight
                    sideLowState += sideLowAlpha * (side - sideLowState);
                    float sideHi = side - sideLowState;

                    float width = 1.0f + 1.05f * smoothVirt;
                    float widenedSide = sideLowState + sideHi * width;

                    float oL = mid + widenedSide;
                    float oR = mid - widenedSide;

                    // Early-reflection Haas cross-feed with warm high-frequency damping
                    int readIdxL = delayWriteIdx - delayOffsetL;
                    if (readIdxL < 0) readIdxL += delayLen;
                    int readIdxR = delayWriteIdx - delayOffsetR;
                    if (readIdxR < 0) readIdxR += delayLen;

                    float rawRefL = delayBufL[readIdxL];
                    float rawRefR = delayBufR[readIdxR];
                    dampStateL += dampAlpha * (rawRefL - dampStateL);
                    dampStateR += dampAlpha * (rawRefR - dampStateR);

                    float ambientFeed = 0.32f * sideHi + 0.14f * mid;
                    delayBufL[delayWriteIdx] = ambientFeed + 0.18f * sR;
                    delayBufR[delayWriteIdx] = ambientFeed - 0.18f * sL;
                    delayWriteIdx++;
                    if (delayWriteIdx >= delayLen) delayWriteIdx = 0;

                    float ambGain = 0.28f * smoothVirt;
                    oL += dampStateL * ambGain;
                    oR -= dampStateR * ambGain;

                    sL = oL;
                    sR = oR;
                }

                sL = softLimit(sL * totalHeadroom);
                sR = softLimit(sR * totalHeadroom);

                if (isFloat) {
                    out.putFloat(sL);
                    out.putFloat(sR);
                } else {
                    out.putShort((short) Math.round(sL * 32767.0f));
                    out.putShort((short) Math.round(sR * 32767.0f));
                }
            } else {
                for (int ch = 0; ch < channelCount; ch++) {
                    float s = isFloat ? inputBuffer.getFloat() : (inputBuffer.getShort() / 32768.0f);
                    if (applyBass) {
                        s = (float) processLowShelf(ch, s);
                    }
                    s = softLimit(s * bassHeadroom);
                    if (isFloat) {
                        out.putFloat(s);
                    } else {
                        out.putShort((short) Math.round(s * 32767.0f));
                    }
                }
            }
        }

        inputBuffer.order(origOrder);
        out.flip();
    }

    private void recomputeLowShelf(float bassAmount) {
        double gainDb = bassAmount * MAX_BASS_GAIN_DB;
        if (gainDb <= 0.01) {
            b0 = 1.0;
            b1 = 0.0;
            b2 = 0.0;
            a1 = 0.0;
            a2 = 0.0;
            return;
        }
        double a = Math.pow(10.0, gainDb / 40.0);
        double w0 = (2.0 * Math.PI * BASS_FREQ_HZ) / sampleRate;
        double cosW0 = Math.cos(w0);
        double sinW0 = Math.sin(w0);
        double alpha = sinW0 / (2.0 * BASS_Q);
        double twoSqrtAAlpha = 2.0 * Math.sqrt(a) * alpha;

        double rawB0 = a * ((a + 1.0) - (a - 1.0) * cosW0 + twoSqrtAAlpha);
        double rawB1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cosW0);
        double rawB2 = a * ((a + 1.0) - (a - 1.0) * cosW0 - twoSqrtAAlpha);
        double rawA0 = (a + 1.0) + (a - 1.0) * cosW0 + twoSqrtAAlpha;
        double rawA1 = -2.0 * ((a - 1.0) + (a + 1.0) * cosW0);
        double rawA2 = (a + 1.0) + (a - 1.0) * cosW0 - twoSqrtAAlpha;

        b0 = rawB0 / rawA0;
        b1 = rawB1 / rawA0;
        b2 = rawB2 / rawA0;
        a1 = rawA1 / rawA0;
        a2 = rawA2 / rawA0;
    }

    private double processLowShelf(int ch, double x) {
        double y = b0 * x + b1 * x1[ch] + b2 * x2[ch] - a1 * y1[ch] - a2 * y2[ch];
        // Guard against NaN/denormals
        if (!Double.isFinite(y) || Math.abs(y) < 1e-18) {
            y = 0.0;
        }
        x2[ch] = x1[ch];
        x1[ch] = x;
        y2[ch] = y1[ch];
        y1[ch] = y;
        return y;
    }

    private static float softLimit(float x) {
        float abs = Math.abs(x);
        if (abs <= LIMITER_KNEE) {
            return x;
        }
        float excess = (abs - LIMITER_KNEE) / LIMITER_HEADROOM;
        float limited = LIMITER_KNEE + LIMITER_HEADROOM * (float) Math.tanh(excess);
        return x < 0.0f ? -limited : limited;
    }

    private void clearFilterState() {
        for (int i = 0; i < x1.length; i++) {
            x1[i] = 0.0;
            x2[i] = 0.0;
            y1[i] = 0.0;
            y2[i] = 0.0;
        }
        sideLowState = 0.0f;
        dampStateL = 0.0f;
        dampStateR = 0.0f;
        for (int i = 0; i < delayBufL.length; i++) {
            delayBufL[i] = 0.0f;
            delayBufR[i] = 0.0f;
        }
        delayWriteIdx = 0;
    }

    @Override
    protected void onFlush() {
        clearFilterState();
    }

    @Override
    protected void onReset() {
        clearFilterState();
        smoothBass = 0.0f;
        smoothVirt = 0.0f;
        lastCoeffBass = -1.0f;
    }
}
