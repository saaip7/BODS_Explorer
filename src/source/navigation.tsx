import { createContext, useContext } from 'react';
import type { Destination } from './index.ts';

export interface Navigation {
  cursor?: Destination;
  selected?: Destination;
  owner: (id: string) => string | undefined;
  available: (target: Destination) => boolean;
  reveal: (target: Destination) => void;
}

export const SourceNavigation = createContext<Navigation | undefined>(undefined);
export const useSource = () => useContext(SourceNavigation);
