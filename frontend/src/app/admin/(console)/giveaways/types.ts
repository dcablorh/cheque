export interface Giveaway {
  id: string;
  slug: string;
  message: string | null;
  shareUsdc: string;
  slots: number;
  potUsdc: string;
  feeUsdc: string;
  claimed: number;
  paid: number;
  attention: number;
  state: 'PENDING_FUNDING' | 'ACTIVE' | 'CLOSED';
  expired: boolean;
  expiresAt: string;
  createdAt: string;
  createdBy: string;
  funderAddress: string;
  createTxHash: string | null;
  closeTxHash: string | null;
}

export interface GiveawayList {
  giveaways: Giveaway[];
  fee: { bps: number; maxUsdc: number } | null;
  network: string;
  emailReady: boolean;
  crossChainReady: boolean;
}
