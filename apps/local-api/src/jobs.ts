import type { AlignmentResult } from "@quran-aligner/shared";

export interface JobRecord {
  jobId: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  createdAt: string;
  updatedAt: string;
  result?: AlignmentResult;
  error?: { code: string; message: string };
  controller: AbortController;
}

export class JobStore {
  private readonly jobs = new Map<string, JobRecord>();

  create(): JobRecord {
    const now = new Date().toISOString();
    const job: JobRecord = {
      jobId: crypto.randomUUID(),
      status: "queued",
      createdAt: now,
      updatedAt: now,
      controller: new AbortController()
    };
    this.jobs.set(job.jobId, job);
    return job;
  }

  get(id: string): JobRecord | undefined {
    return this.jobs.get(id);
  }

  publicView(job: JobRecord) {
    const { controller: _controller, ...publicJob } = job;
    return publicJob;
  }

  update(job: JobRecord, patch: Partial<JobRecord>): void {
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    job.controller.abort();
    this.update(job, { status: "cancelled" });
    return true;
  }
}
