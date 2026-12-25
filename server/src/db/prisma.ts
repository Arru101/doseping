import { PrismaClient } from '@prisma/client';
import '../config/env';

declare global {
  // eslint-disable-next-line no-var
  var __dosepingPrisma: PrismaClient | undefined;
}

export const prisma =
  global.__dosepingPrisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  global.__dosepingPrisma = prisma;
}
