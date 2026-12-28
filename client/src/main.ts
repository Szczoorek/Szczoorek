import { websocket, defaultUrl } from './net.ts';
import { startClient } from './app.ts';

startClient({ connect: websocket(defaultUrl()) });
