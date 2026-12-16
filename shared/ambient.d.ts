declare module '*.css';
declare module '*.svg';
declare module '*.png';
declare module '@langfuse/client';
declare module '@langfuse/otel';
declare module '@opentelemetry/sdk-node';

declare global {
  namespace Express {
    interface Request {
      workspace?: string;
      device?: any;
      role?: string;
      [key: string]: any;
    }
  }
}

export {};
