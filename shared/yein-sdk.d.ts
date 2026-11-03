// Type definitions for the yein SDK (/yein-sdk.js). Used by yein Studio for completion.
declare namespace YeinSDK {
  interface Player {
    /** Public player id (shared with everyone). */
    id: string;
    name: string;
    avatar: string;
    connected: boolean;
  }
  interface RankingEntry { playerId: string; label?: string; }
  interface EndResult { title?: string; ranking?: RankingEntry[]; text?: string; }
  interface ActionMessage<T = any> { from: string; name: string; data: T; }
  type EventMap = {
    state: any;
    action: ActionMessage;
    event: ActionMessage;
    to: ActionMessage;
    players: Player[];
  };
  interface ApiResult { ok: boolean; error?: string; [k: string]: any; }
  interface Api {
    /** Call any common API path, e.g. "dict/has". */
    call(path: string, params?: object): Promise<ApiResult>;
    dict: {
      /** Is the word in the Yozakura dictionary? -> {ok, has} */
      has(word: string): Promise<ApiResult & { has?: boolean }>;
      /** A random word for a difficulty -> {ok, word, reading} */
      question(difficulty?: number | string): Promise<ApiResult & { word?: string; reading?: string }>;
    };
    store: {
      /** Room-scoped key/value storage (64KB per room, removed with the room). */
      get(key: string): Promise<ApiResult & { value?: any }>;
      set(key: string, value: any): Promise<ApiResult>;
    };
    /** The room's shared seed -> {ok, seed} */
    seed(): Promise<ApiResult & { seed?: number }>;
  }
  interface Room {
    /** Me (public id + name). */
    me: Player;
    players: Player[];
    hostId: string;
    readonly isHost: boolean;
    /** Shared seed for this game round. */
    seed: number;
    /** Deterministic random number in [0, 1) from the shared seed. */
    rng(): number;
    /** Current shared state (set by the host). */
    state: any;
    roomCode: string;
    /** True in mock mode (?mock=N or opened directly). */
    mock: boolean;
    /** Host only: replace the whole state and send it to everyone. */
    setState(state: any): void;
    /** Host only: shallow-merge into the state and send it to everyone. */
    patchState(patch: object): void;
    /** Send an action to the host. */
    action(name: string, data?: any): void;
    /** Send a one-off event to everyone (including yourself). */
    event(name: string, data?: any): void;
    /** Send private data to one player. */
    to(playerId: string, name: string, data?: any): void;
    /** Host only: end the game and return to the lobby. */
    end(result?: EndResult): void;
    /** Show a toast on the room page. */
    toast(text: string): void;
    on<K extends keyof EventMap>(type: K, fn: (payload: EventMap[K]) => void): () => void;
    off<K extends keyof EventMap>(type: K, fn: (payload: EventMap[K]) => void): void;
    player(id: string): Player | null;
    api: Api;
  }
}

declare const Yein: {
  /** Resolves when the room info arrives. */
  connect(): Promise<YeinSDK.Room>;
  /** Mock mode only: pretend player `from` sent an action to the host. */
  mockAction(from: string, name: string, data?: any): void;
  version: string;
};
