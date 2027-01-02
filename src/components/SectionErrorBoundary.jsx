import { Component } from 'react';

/**
 * Lightweight section-level ErrorBoundary so non-fatal crashes in isolated
 * modules (e.g., WebGL 3D canvas on older GPUs) degrade gracefully without
 * taking down the rest of the SonicView player.
 */
export default class SectionErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    if (this.props.onError) {
      this.props.onError(error);
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}
