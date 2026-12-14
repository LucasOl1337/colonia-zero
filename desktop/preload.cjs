// Ponte mínima entre o jogo e o app de PC. No navegador (site público) ela não existe
// e o jogo usa as alternativas da web (download do PNG, tela cheia do navegador).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coloniaDesktop', {
  isDesktop: true,
  /** Salva um print da janela inteira em ~/Imagens/Colonia Zero e devolve o caminho. */
  capturar: (nome) => ipcRenderer.invoke('cz:capturar', String(nome || 'colonia-zero')),
  /** Abre a pasta de prints ("prints") ou de vídeos ("videos") no gerenciador de arquivos. */
  abrirPasta: (tipo) => ipcRenderer.invoke('cz:abrir-pasta', tipo === 'videos' || tipo === 'saves' ? tipo : 'prints'),
  /** Grava um arquivo de texto (estado, CSV, JSON) em ~/Documentos/Colonia Zero e devolve o caminho. */
  salvarArquivo: (nome, conteudo) => ipcRenderer.invoke('cz:salvar-arquivo', String(nome || ''), String(conteudo ?? '')),
  telaCheia: () => ipcRenderer.invoke('cz:tela-cheia'),
  versao: () => ipcRenderer.invoke('cz:versao'),
});
