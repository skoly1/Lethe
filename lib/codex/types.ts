export type CodexLoginState = {
  id: string;
  status: "pending" | "complete" | "error";
  error?: string | null;
};

export type CodexAccount = {
  connected: boolean;
  authMode?: string | null;
  planType?: string | null;
  email?: string | null;
  login?: CodexLoginState | null;
};

export type CodexDeviceLogin = {
  loginId: string;
  verificationUrl: string;
  userCode: string;
};
