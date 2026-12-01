"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { hasDeviceWallet, readWallets } from "@/lib/wallets";
import { Connect } from "../connect";

export default function Create() {
  const router = useRouter();

  useEffect(() => {
    readWallets();
    if (hasDeviceWallet()) router.replace("/");
  }, [router]);

  return <Connect />;
}
