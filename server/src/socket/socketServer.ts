import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { env } from '../config/env';
import { verifyAccessToken, AuthPayload } from '../middleware/auth';
import { prisma } from '../db/prisma';

let ioInstance: SocketIOServer | null = null;

interface AuthedSocket extends Socket {
  user?: AuthPayload;
  pharmacyId?: string | null;
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: [
        env.clientOrigin,
        'https://doseping-one.vercel.app',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
      ],
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 15000,
    pingTimeout: 10000,
  });

  io.use((socket: AuthedSocket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      (socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '') as
        | string
        | undefined);
    if (!token) {
      next(new Error('Authentication token required'));
      return;
    }
    try {
      socket.user = verifyAccessToken(token);
      next();
    } catch {
      next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', async (socket: AuthedSocket) => {
    const user = socket.user;
    if (!user) return;

    socket.join(`user:${user.userId}`);

    if (user.role === 'ADMIN') {
      socket.join('admins');
    }

    if (user.role === 'PHARMACIST') {
      try {
        const pharmacy = await prisma.pharmacy.findUnique({
          where: { ownerUserId: user.userId },
          select: { id: true, verificationStatus: true },
        });
        if (pharmacy) {
          socket.pharmacyId = pharmacy.id;
          socket.join(`pharmacy:${pharmacy.id}`);
        }
      } catch {
        // Ignore transient error
      }
    }

    socket.on('broadcast:subscribe', (broadcastId: string) => {
      if (typeof broadcastId === 'string' && broadcastId.length > 0) {
        socket.join(`broadcast:${broadcastId}`);
      }
    });

    socket.on('pharmacy:join', (pharmacyId: string) => {
      if (user.role === 'PHARMACIST' || user.role === 'ADMIN') {
        socket.join(`pharmacy:${pharmacyId}`);
      }
    });

    socket.emit('connected', {
      userId: user.userId,
      role: user.role,
      pharmacyId: socket.pharmacyId ?? null,
      serverTime: new Date().toISOString(),
    });
  });

  ioInstance = io;
  return io;
}

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function emitToPharmacy(pharmacyId: string, event: string, payload: unknown): void {
  ioInstance?.to(`pharmacy:${pharmacyId}`).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}

export function emitToBroadcast(broadcastId: string, event: string, payload: unknown): void {
  ioInstance?.to(`broadcast:${broadcastId}`).emit(event, payload);
}

export function emitToAdmins(event: string, payload: unknown): void {
  ioInstance?.to('admins').emit(event, payload);
}

export function emitGlobal(event: string, payload: unknown): void {
  ioInstance?.emit(event, payload);
}
