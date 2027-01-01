"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAccountPermissions } from "./AccountPermissions";

export default function AddBookLink({ children, className }: { children: ReactNode; className: string }) {
  const permissions = useAccountPermissions();
  if (!permissions?.includes("resources.add_resource")) return null;

  return (
    <Link href="/admin/resources/new" className={className}>
      {children}
    </Link>
  );
}
