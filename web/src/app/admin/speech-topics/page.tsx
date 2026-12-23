"use client";

import EntityAdmin from "@/components/admin/EntityAdmin";

export default function Page() {
  return <EntityAdmin kind="speech_topic" title="موضوعات سخنرانی" one="موضوع" page="/speeches" parentLabel="موضوع مادر (اختیاری)" />;
}
