import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { DebateRoom } from './components/DebateRoom';
import { installMobileControls } from './mobileControls';

installMobileControls();

/** Erro de desenho no React não pode deixar a tela vazia: mostra o aviso e o botão de recarregar. */
class CrashScreen extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Colônia Zero caiu:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <strong>Ops, o jogo travou.</strong>
        <span>{this.state.error.message}</span>
        <button type="button" onClick={() => window.location.reload()}>
          Recarregar
        </button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <CrashScreen>
      {location.pathname === '/debate' ? <DebateRoom onExit={() => location.assign('/')} /> : <App />}
    </CrashScreen>
  </React.StrictMode>,
);
