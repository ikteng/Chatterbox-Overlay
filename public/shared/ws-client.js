// Shared client for the control panel and browser sources.
function connectReconnectingWs(onMessage, retryMs = 2000, { path = '/ws', onOpen, onClose } = {}) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';

  function connect() {
    const ws = new WebSocket(protocol + '//' + location.host + path);
    ws.onopen = () => onOpen?.();
    ws.onmessage = (event) => onMessage(JSON.parse(event.data));
    ws.onclose = () => {
      onClose?.();
      setTimeout(connect, retryMs);
    };
    return ws;
  }

  return connect();
}
