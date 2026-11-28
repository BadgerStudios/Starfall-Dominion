import type { Command, GameState, SimEvent } from '../sim/types';

export type DrawerId = 'contracts' | 'activities' | 'station' | 'shipyard' | 'refit' | 'ledger';

export interface ModalSpec {
  title: string;
  kicker?: string;
  /** Pre-escaped HTML body. */
  body: string;
  confirm?: { label: string; act: string };
  /** Body is regenerated on every render from live settings. */
  dynamic?: 'settings';
  dismiss: string;
  /** This modal is the pause menu; the pause keys close it. */
  pause?: boolean;
}

/** View-only state. Nothing here is canonical or saved with the campaign. */
export interface UiState {
  selectedShip: number | null;
  /** Further ships selected with the primary one, for group orders. */
  group: number[];
  selectedNode: string | null;
  /** A travel order being previewed, awaiting confirmation. */
  pending: { shipId: number; to: string } | null;
  drawer: DrawerId | null;
  refitShip: number | null;
  /** Which side panel is open as a sheet on narrow screens. */
  sheet: 'roster' | 'inspector' | null;
  modal: ModalSpec | null;
  menuOpen: boolean;
  /** Dialogue currently on screen, if any. */
  scene: SceneCursor | null;
  /** Activities drawer filters. */
  activityNode: string;
  activityReadyOnly: boolean;
  /** Title screen is showing. */
  title: boolean;
}

export interface SceneCursor {
  sceneId: string;
  /** Index into the scene's lines, or into the reply once a choice is made. */
  index: number;
  phase: 'lines' | 'choice' | 'reply';
  /** Option picked, while its reply plays. */
  optionId: string | null;
}

/**
 * The UI's only route to the simulation: read a snapshot, send an intent.
 * Panels never mutate canonical state themselves.
 */
export interface Host {
  state(): GameState;
  send(cmd: Command): SimEvent[];
  speed(): number;
  setSpeed(multiplier: number): void;
  newGame(): void;
  save(): boolean;
  focusNode(id: string): void;
  muted(): boolean;
  setMuted(value: boolean): void;
  /** Rendered image of a hull, as a data URL, or '' if unavailable. */
  thumb(hullId: string): string;
  quality(): 'performance' | 'high' | 'ultra';
  setQuality(quality: 'performance' | 'high' | 'ultra'): void;
  renderSize(): { width: number; height: number };
  hasSave(): boolean;
  /** Online play: whether a server is reachable, and who is signed in. */
  online(): { available: boolean; signedIn: boolean; name: string; status: 'ok' | 'syncing' | 'reconnecting' };
  /** Sign in or create an account. Resolves to an error message, or null on success. */
  signIn(name: string, password: string, create: boolean): Promise<string | null>;
  signOut(): void;
}
