"use client";

import { useParams } from "next/navigation";
import { JournalEntryView } from "@/components/journal_entry";

export default function JournalEntryPage() {
  const params = useParams<{ pkg: string }>();
  return <JournalEntryView pkg={decodeURIComponent(params.pkg)} />;
}