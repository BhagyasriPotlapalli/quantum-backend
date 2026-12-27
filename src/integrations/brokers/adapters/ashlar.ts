import { ServiceUnavailableError } from "../../../utils/appError.js";
import type { BrokerAdapter, BrokerGrant, BrokerMetadata, BrokerSession } from "../types.js";

export class AshlarAdapter implements BrokerAdapter {
  public readonly broker = "ashlar" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Ashlar Securities",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "client_id",
      requiredCredentialFields: ["api_key", "api_secret"],
    };
  }

  async connect(
    _credentials: Record<string, unknown>,
    _connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    throw new ServiceUnavailableError(
      "Ashlar live login handshake is scaffolded; wire Ashlar API before enabling live connect.",
      "BROKER_ADAPTER_NOT_IMPLEMENTED",
    );
  }

  async disconnect(_session?: BrokerSession): Promise<void> {
    // Release Ashlar resources once live adapter is enabled.
  }
}
