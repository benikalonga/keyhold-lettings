import { lettingCommands } from '../domain/lettings';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...lettingCommands,
};
