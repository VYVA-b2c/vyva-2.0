import { apiFetch } from "@/lib/queryClient";

export type BrainCoachEnrollment = {
  id: string;
  program_key: string;
  state: string;
  sessions_completed: number;
  started_at: string;
  name: string;
  sessions_week: number;
  session_target: number | null;
  minutes: number;
};

export type BrainCoachEnrollmentResponse = {
  enrollment: BrainCoachEnrollment | null;
  self_enrollable: boolean;
};

async function enrollmentResponse(response: Response): Promise<BrainCoachEnrollmentResponse> {
  const body = await response.json().catch(() => ({})) as Partial<BrainCoachEnrollmentResponse> & { error?: string };
  if (!response.ok) throw new Error(body.error || "Brain Coach enrollment is unavailable");
  return {
    enrollment: body.enrollment ?? null,
    self_enrollable: body.self_enrollable === true,
  };
}

export async function getBrainCoachEnrollment() {
  return enrollmentResponse(await apiFetch("/api/brain-coach/enrollment"));
}

export async function joinMemoryAndFocus() {
  return enrollmentResponse(await apiFetch("/api/brain-coach/enrollment", {
    method: "POST",
    body: JSON.stringify({ program_key: "memory_and_focus" }),
  }));
}
