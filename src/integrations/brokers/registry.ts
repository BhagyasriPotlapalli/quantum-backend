import type { BrokerAdapter, BrokerId, BrokerMetadata } from "./types.js";
import { AshlarAdapter } from "./adapters/ashlar.js";
import { DhanAdapter } from "./adapters/dhan.js";
import { KotakAdapter } from "./adapters/kotak.js";
import { ZerodhaAdapter } from "./adapters/zerodha.js";

export class BrokerRegistry {
  private readonly adapters = new Map<BrokerId, BrokerAdapter>();

  constructor(adapters: BrokerAdapter[]) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.broker, adapter);
    }
  }

  get(code: string): BrokerAdapter | undefined {
    return this.adapters.get(code.toLowerCase() as BrokerId);
  }

  listMetadata(): BrokerMetadata[] {
    return Array.from(this.adapters.values()).map((adapter) => adapter.getMetadata());
  }
}

export function createDefaultBrokerRegistry(): BrokerRegistry {
  return new BrokerRegistry([
    new KotakAdapter(),
    new DhanAdapter(),
    new ZerodhaAdapter(),
    new AshlarAdapter(),
  ]);
}
