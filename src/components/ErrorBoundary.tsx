import { Component, type ReactNode } from 'react'

/**
 * Error boundary — prevents a single component crash from blanking the whole page.
 * Wrap chart components so a Recharts/render error shows a fallback card instead of
 * taking down the app.
 */
interface Props { children: ReactNode; fallback?: ReactNode }
interface State { hasError: boolean; message: string }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? (
        <div className="bg-card-soft rounded-lg border border-danger/30 p-4 text-sm">
          <p className="text-danger font-semibold">This component failed to render.</p>
          <p className="text-muted text-xs mt-1">{this.state.message}</p>
          <p className="text-muted text-xs mt-2">Edit your inputs and reload the page.</p>
        </div>
      )
    }
    return this.props.children
  }
}
