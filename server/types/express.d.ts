// Shared by the Express app and functions that compile without auth middleware.
export {};

declare global {
  namespace Express {
    interface User {
      id: string;
      email?: string | null;
      role?: string;
      authProvider?: "legacy" | "supabase";
      [key: string]: unknown;
    }

    interface Request {
      user?: User;
    }
  }
}
