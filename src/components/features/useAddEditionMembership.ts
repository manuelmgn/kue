"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addEditionToMyFestivalsAction } from "@/actions/festival-actions";
import { useI18n } from "@/i18n/context";

/**
 * Shared state and handler for adding a festival edition to the current user's festivals.
 */
export function useAddEditionMembership(editionId: string, initialInMyFestivals: boolean) {
  const { dict } = useI18n();
  const router = useRouter();
  const [inMyFestivals, setInMyFestivals] = useState(initialInMyFestivals);
  const [addingEdition, setAddingEdition] = useState(false);
  const [membershipError, setMembershipError] = useState<string | null>(null);

  useEffect(() => {
    setInMyFestivals(initialInMyFestivals);
  }, [initialInMyFestivals]);

  const handleAddToMyFestivals = async (onError?: (message: string) => void) => {
    setAddingEdition(true);
    setMembershipError(null);
    try {
      const res = await addEditionToMyFestivalsAction(editionId);
      if (!res.ok) {
        setMembershipError(res.error);
        onError?.(res.error);
        return false;
      }
      setInMyFestivals(true);
      router.refresh();
      return true;
    } catch {
      setMembershipError(dict.common.unexpectedError);
      onError?.(dict.common.unexpectedError);
      return false;
    } finally {
      setAddingEdition(false);
    }
  };

  return {
    inMyFestivals,
    addingEdition,
    membershipError,
    setMembershipError,
    handleAddToMyFestivals,
  };
}
