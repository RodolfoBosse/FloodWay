import React from 'react';
/** Última linha: erro de render vira tela honesta com recarregar,
 * nunca página branca em emergência. */
export default class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { erro: false }; }
  static getDerivedStateFromError() { return { erro: true }; }
  componentDidCatch(erro) { console.error('[nacota] erro de interface:', erro?.message); }
  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <main style={{ padding: 24, fontFamily: 'system-ui, sans-serif', background: '#f6f1e3', color: '#04303f', minHeight: '100dvh' }}>
        <h1>Na Cota</h1>
        <p>Algo quebrou nesta tela. A leitura oficial continua na fonte ANA/SGB; recarregue para voltar ao mapa.</p>
        <button onClick={() => window.location.reload()} style={{ padding: '12px 20px', fontWeight: 700 }}>Recarregar</button>
      </main>
    );
  }
}
