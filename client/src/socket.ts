import { io, Socket } from 'socket.io-client';
import { API_ORIGIN, getStoredToken } from './api';

let socket: Socket | null = null;

export function connectSocket(): Socket | null {
  const token = getStoredToken();
  if (!token) return null;

  if (socket) {
    socket.auth = { token };
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(API_ORIGIN || window.location.origin, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: Infinity,
    timeout: 10000,
  });

  // Immediately reconnect when device regains internet/Wi-Fi
  window.addEventListener('online', () => {
    if (socket && !socket.connected && getStoredToken()) {
      socket.connect();
    }
  });

  return socket;
}

export function getSocket(): Socket | null {
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}
