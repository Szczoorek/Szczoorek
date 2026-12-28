/** Game definitions received from the server on connect. */
import type { ClientContent } from '../../engine/content.ts';
export type { ClientContent };
export type ItemDef = ClientContent['items'][number];
export type SpellDef = ClientContent['spells'][number];
export type LookDef = ClientContent['monsters'][number]['look'];
export type VocationDef = ClientContent['vocations'][number];
