package com.sonicview.app;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class UpdateCheckJobService extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        int jobId = params != null ? params.getJobId() : -1;
        if (jobId == SonicViewNotifications.JOB_ID_DAILY_REMINDER) {
            SonicViewNotifications.notifyDailyReminder(getApplicationContext());
            return false;
        }
        if (jobId == SonicViewNotifications.JOB_ID_UPDATE_CHECK) {
            Thread worker = new Thread(() -> {
                try {
                    SonicViewNotifications.checkForUpdateAndNotify(getApplicationContext());
                } finally {
                    jobFinished(params, false);
                }
            }, "sv-update-check");
            worker.setDaemon(true);
            worker.start();
            return true;
        }
        return false;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
