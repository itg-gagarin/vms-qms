"use client";

import { useDirectUpload } from "@/components/ui/direct-upload";

/** The supplier's reply files for "Mark returned"; uploaded straight to storage when `direct` is on. */
export function ReplyFiles({ direct = false }: { direct?: boolean }) {
  useDirectUpload(direct, "reply");
  return <input id="files" name="files" type="file" multiple required className="input h-auto py-1.5" accept=".pdf,.eml,.msg,.txt,.docx,.xlsx,image/*" />;
}
