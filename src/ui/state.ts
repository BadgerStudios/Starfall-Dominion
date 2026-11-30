import type { PickTarget } from '../render/systemView';
import type { Command, GameState, Point, SimEvent, SlotId } from '../sim/types';
import type { ArtGroup } from './art';
import type { GoodKind, SocialClient } from './social';

export type DrawerId = 'overview' | 'fleet' | 'contracts' | 'activities' | 'station' | 'shipyard' | 'refit' | 'ledger' | 'shelf' | 'store';

export interface ModalSpec {
  title: string;
  kicker?: string;
  /** Pre-escaped HTML body. */
  body: string;
  confirm?: { label: string; act: string };
  /** Body is regenerated on every render: from live settings, a player's profile, or the profile editor. */
  dynamic?: 'settings' | 'profile' | 'profile-edit';
  /** The player a `profile` dialog shows. */
  subject?: string;
  dismiss: string;
  /** This modal is the pause menu; the pause keys close it. */
  pause?: boolean;
  /** Picture across the top of the dialog. */
  art?: { group: ArtGroup; id: string };
  /** Wider layout for reports with tables. */
  wide?: boolean;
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
  /** Hold menu on screen: what was held, and where. */
  ctx: { target: PickTarget; x: number; y: number } | null;
  /** The slide-out chat panel beside the map is open. */
  chatbar: boolean;
  /** The account dropdown under the avatar is open. */
  account: boolean;
  /** A screen or dialog parked as a chip, state kept, until restored. */
  minimized: { kind: 'screen'; id: DrawerId } | { kind: 'modal'; spec: ModalSpec } | null;
  /** Side panels folded away to a restore tab. */
  hidden: { roster: boolean; inspector: boolean };
  /** Sub-tab chosen on each screen. */
  tabs: Partial<Record<DrawerId, string>>;
  /** Contract shown in the Contracts detail pane. */
  mission: string | null;
  /** Refit: slot whose components the inventory is filtered to. */
  refitSlot: SlotId | null;
  /** Shelf screen: filters, drafts and form fields, kept across re-renders. */
  shelf: ShelfState;
  /** Fleet shown in the Fleet screen's detail pane. */
  fleet: number | null;
  /** Fleet groups collapsed in the Fleet panel; 0 is the unassigned group. */
  folded: number[];
  /** Fleet whose name is being edited inline, if any. */
  renaming: number | null;
  /** Ship whose "Assign to" picker is open on the Ships tab. */
  assignPick: number | null;
  /** Need id -> the situation it was dismissed in; it comes back when that changes. */
  snoozed: Record<string, string>;
  statWindow: string;
  codexQuery: string;
  /** The people whose codex entry was opened from the map. */
  people: string;
  codexKind: string;
  /** First-visit tips already read. */
  tipsSeen: string[];
  /** The objective tracker over the hint bar is open. */
  tracker: boolean;
  /** Highest battle report id that has been on screen, for this campaign. */
  reportsRead: number;
  /** Handbook goals reached on this device. */
  goalsDone: string[];
  /** The finder palette (G). */
  finder: { open: boolean; query: string; index: number };
  /** Screens opened at least once on this device, for the New dot on newly useful ones. */
  visited: string[];
  /** Named points in open space, kept on this device. */
  bookmarks: import('./finder').Bookmark[];
}

/** Shelf screen view state. Form fields are kept as typed, so a half-written number survives a redraw. */
export interface ShelfState {
  /** 'shelf', 'alliance', or a direct-message channel 'dm:a:b'. */
  channel: string;
  draft: string;
  playerSort: 'name' | 'tag' | 'ships' | 'seen';
  playerDesc: boolean;
  playerSearch: string;
  market: 'buy' | 'sell' | 'mine';
  marketKind: GoodKind | '';
  buyListing: number | null;
  buyAmount: string;
  sellKind: GoodKind;
  sellItem: string;
  sellAmount: string;
  sellPrice: string;
  /** Buy-order form on the Buy view. */
  orderAmount: string;
  orderPrice: string;
  donate: string;
  payoutTo: string;
  payoutAmount: string;
  invitee: string;
  createName: string;
  createTag: string;
  createErrors: { name: string; tag: string };
  /** Friends tab: the "Add friend by name" field. */
  friendName: string;
  /** Profile editor drafts, seeded from the saved profile when it opens. */
  editEmblem: string;
  editTitle: string;
  editBio: string;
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
  focusPoint(point: Point): void;
  focusShip(id: number): void;
  /** Flash a marker on the map where an order lands. */
  mark(point: Point): void;
  muted(): boolean;
  setMuted(value: boolean): void;
  /** Rendered image of a hull, as a data URL, or '' if unavailable. */
  thumb(hullId: string): string;
  quality(): 'performance' | 'high' | 'ultra';
  setQuality(quality: 'performance' | 'high' | 'ultra'): void;
  renderSize(): { width: number; height: number };
  /** Interface size: Auto follows the screen; Smaller and Larger nudge it. */
  uiSize(): 'smaller' | 'auto' | 'larger';
  setUiSize(size: 'smaller' | 'auto' | 'larger'): void;
  /** The interface zoom in effect, for the settings readout. */
  uiZoom(): number;
  hasSave(): boolean;
  lenses(): import('../render/systemView').Lenses;
  setLens(name: keyof import('../render/systemView').Lenses, on: boolean): void;
  /** Online play: whether a server is reachable, and who is signed in. */
  online(): { available: boolean; signedIn: boolean; name: string; status: 'ok' | 'syncing' | 'reconnecting' };
  /** Sign in or create an account. Resolves to an error message, or null on success. */
  signIn(name: string, password: string, create: boolean): Promise<string | null>;
  signOut(): void;
  /** Ask the server for the campaign now, after something moved goods outside the sim. */
  sync(): void;
  /** The shared world: chat, players, alliance and market. Only answers while signed in. */
  social: SocialClient;
  /** Whether the server takes payments: null until the store has been asked. */
  storePayments(): boolean | null;
  /** Open the payment page for a pack or offer. Resolves to an error message, or null when leaving for checkout. */
  checkout(productId: string): Promise<string | null>;
  /** Peoples recorded on this device, and where their ships dwell now. */
  peoples(): { seen: ReadonlySet<string>; where: Readonly<Record<string, string[]>> };
  /** Radio chatter from passing traffic, newest first, for the feed. */
  radio(): readonly string[];
}
