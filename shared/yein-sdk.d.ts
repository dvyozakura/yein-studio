// yein SDK (/yein-sdk.js) の型。yein Studio の補完用。本番 yein の public/yein-sdk.js と同じ API + 共通API(yein.api)。
declare namespace YeinSDK {
  interface Player {
    /** 公開 ID(全員に見える)。 */
    id: string;
    name: string;
    avatar: string;
    connected: boolean;
  }
  interface RankingEntry { playerId: string; label?: string; }
  interface EndResults { title?: string; ranking?: RankingEntry[]; text?: string; }
  interface Message<T = any> { from: string; name: string; data: T; }
  type EventMap = {
    /** 共有 state が変わった(ホストの setState / patchState)。 */
    state: any;
    /** 参加者 → ホスト。ホストにだけ届く。 */
    action: Message;
    /** 誰か → 全員(自分にも届く)。 */
    event: Message;
    /** 誰か → 自分だけ。 */
    to: Message;
    /** 参加者の接続状態が変わった。 */
    players: Player[];
  };
  interface ApiResult { ok: boolean; error?: string; message?: string; [k: string]: any; }
  type Difficulty = 'EASY' | 'NORMAL' | 'HARD' | 'EXTRA' | 'MISERABLE' | 'ENDGAME';
  interface DictQuestion { ok: boolean; error?: string; length?: number; position?: number; char?: string; candidates?: number; answer?: string | null; }
  interface Api {
    /** 共通API を直接呼ぶ(例 "dict/has")。 */
    call(path: string, params?: object): Promise<ApiResult>;
    dict: {
      /** 夜桜の辞書にその読みがあるか -> {ok, has, surface} */
      has(word: string): Promise<ApiResult & { has?: boolean; word?: string; surface?: string | null }>;
      /** 夜桜と同じ出題 -> {ok, length, position(0 始まり), char, candidates, answer} */
      question(difficulty?: Difficulty, opts?: { used?: string[] | string; prev?: string }): Promise<DictQuestion>;
      /** 夜桜と同じ判定 -> {ok, word, surface} | {ok:false, error} */
      check(q: { word: string; length: number; position: number; char: string; used?: string[] | string }): Promise<ApiResult & { word?: string; surface?: string | null }>;
    };
    store: {
      /** 部屋ごとの小さな保存(64KB、部屋が消えたら消える)。 */
      get(key: string): Promise<ApiResult & { value?: any }>;
      /** value=null で削除。 */
      set(key: string, value: any): Promise<ApiResult>;
    };
    /** 部屋のシード -> {ok, seed} */
    seed(): Promise<ApiResult & { seed?: number }>;
  }
  interface Yein {
    /** 自分。 */
    me: Player;
    /** 参加者(ホストも含む)。 */
    players: Player[];
    hostId: string;
    /** 自分がホスト(ゲーム進行役)か。 */
    isHost: boolean;
    /** 部屋で共有される乱数シード。 */
    seed: number;
    /** 今の共有 state(ホストが更新)。 */
    state: any;
    room: { code: string; gameId: string } | null;
    ready: boolean;
    /** seed 由来の決定的乱数 0..1(全員で同じ列)。 */
    rng(): number;
    /** ホスト専用: state を丸ごと置き換えて全員へ。 */
    setState(state: any): void;
    /** ホスト専用: 浅いマージで更新して全員へ。 */
    patchState(patch: object): void;
    /** 参加者 → ホスト(ホストが呼ぶと自分の action ハンドラに届く)。 */
    action(name: string, data?: any): void;
    /** 誰か → 全員(自分にも届く)。 */
    event(name: string, data?: any): void;
    /** 誰か → 特定の一人。 */
    to(playerId: string, name: string, data?: any): void;
    /** ホスト専用: ゲーム終了 → ロビーへ(結果が表示される)。 */
    end(results?: EndResults): void;
    /** 親画面の通知。 */
    toast(text: string): void;
    on<K extends keyof EventMap>(name: K, fn: (payload: EventMap[K]) => void): () => void;
    off<K extends keyof EventMap>(name: K, fn: (payload: EventMap[K]) => void): void;
    player(id: string): Player | null;
    /** 部屋情報が届いたら解決する(Yein.connect() と同じ)。 */
    connect(): Promise<Yein>;
    /** 共通API(投稿ゲームは server.mjs の代わりにこれを使う)。 */
    api: Api;
    /** モックモード(iframe の外で直接開いたとき)だけ: ダミーの参加者として action を送る。 */
    mockAction?(from: string, name: string, data?: any): void;
    mockPlayers?: Player[];
  }
}

/** <script src="/yein-sdk.js"></script> で使える。const yein = await Yein.connect(); */
declare const Yein: YeinSDK.Yein;
