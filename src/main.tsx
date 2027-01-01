// Application entry point — mounts the root Preact component.

import { render, Component, type ComponentChildren } from 'preact'
import { AlertTitle } from './components/DialogHeader'
import { Button } from './components/Controls'
import './index.css'
import './controls.css'
import './fields.css'
import './titles.css'
import './library.css'
import { App } from './app.tsx'

class ErrorBoundary extends Component<{ children: ComponentChildren }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled render error:', error)
  }

  render() {
    if (this.state.error) {
      return (
        <div data-surface="dialog" class="p-8 max-w-xl mx-auto flex flex-col gap-4 items-start">
          <AlertTitle error page>Something went wrong</AlertTitle>
          <p>The app encountered an unexpected error. Your fonts are still saved in localStorage.</p>
          <pre class="bg-gray-100 text-red-800 p-4 rounded max-w-full overflow-auto text-sm">{this.state.error.message}</pre>
          <Button intent="primary" onClick={() => this.setState({ error: null })}>Try again</Button>
        </div>
      )
    }
    return this.props.children
  }
}

render(<ErrorBoundary><App /></ErrorBoundary>, document.getElementById('app')!)
