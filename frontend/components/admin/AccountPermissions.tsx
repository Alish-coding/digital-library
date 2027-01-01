"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { getCurrentAccountPermissions } from "../../lib/admin-api";

export const AccountPermissionsContext = createContext<readonly string[] | null>(null);

export function AccountPermissionsProvider({ children }: { children: ReactNode }) {
  const [permissions, setPermissions] = useState<readonly string[] | null>(null);

  useEffect(() => {
    let active = true;
    getCurrentAccountPermissions()
      .then((permissions) => {
        if (active) setPermissions(permissions);
      })
      .catch(() => {
        if (active) setPermissions([]);
      });

    return () => { active = false; };
  }, []);

  return (
    <AccountPermissionsContext.Provider value={permissions}>
      {children}
    </AccountPermissionsContext.Provider>
  );
}

export function useAccountPermissions() {
  return useContext(AccountPermissionsContext);
}
