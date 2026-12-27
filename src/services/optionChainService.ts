export interface OptionTick {
  marketId: string;
  symbol: string;
  expiry: string;
  strike: string;
  optionType: "CE" | "PE";
  ltp?: number;
  iv?: number | null;
  oi?: number;
  volume?: number;
  bid?: number;
  ask?: number;
  exchangeTimestamp?: string;
  broker: string;
  receivedAt: string;
  sequence: number;
}

export class OptionChainStore {
  private sequence = 0;
  private readonly chains = new Map<string, Map<string, OptionTick>>();
  private readonly dirty = new Map<string, Map<string, OptionTick>>();

  private chainKey(symbol: string, expiry: string): string {
    return `${symbol.toUpperCase()}:${expiry}`;
  }

  upsert(tick: Omit<OptionTick, "sequence">): OptionTick {
    this.sequence += 1;
    const stored: OptionTick = { ...tick, sequence: this.sequence };
    const key = this.chainKey(tick.symbol, tick.expiry);

    let chain = this.chains.get(key);
    if (!chain) {
      chain = new Map();
      this.chains.set(key, chain);
    }
    chain.set(tick.marketId, stored);

    let dirtyChain = this.dirty.get(key);
    if (!dirtyChain) {
      dirtyChain = new Map();
      this.dirty.set(key, dirtyChain);
    }
    dirtyChain.set(tick.marketId, stored);

    return stored;
  }

  snapshot(symbol: string, expiry: string): OptionTick[] {
    const chain = this.chains.get(this.chainKey(symbol, expiry));
    return chain ? Array.from(chain.values()) : [];
  }

  drainDirty(): Map<string, OptionTick[]> {
    const drained = new Map<string, OptionTick[]>();
    for (const [key, updates] of this.dirty.entries()) {
      if (updates.size > 0) {
        drained.set(key, Array.from(updates.values()));
      }
    }
    this.dirty.clear();
    return drained;
  }
}
