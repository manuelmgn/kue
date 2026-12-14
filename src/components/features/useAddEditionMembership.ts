"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  addEditionToMyFestivalsAction,
  removeEditionFromMyFestivalsAction,
} from "@/actions/festival-actions";
import { useI18n } from "@/i18n/context";

/**
 * Shared state and handlers for adding/removing a festival edition in the current user's festivals.
 */
export function useAddEditionMembership(editionId: string, initialInMyFestivals: boolean) {
  const { dict } = useI18n();
  const router = useRouter();
  const [inMyFestivals, setInMyFestivals] = useState(initialInMyFestivals);
  const [addingEdition, setAddingEdition] = useState(false);
  const [removingEdition, setRemovingEdition] = useState(false);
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

  const handleRemoveFromMyFestivals = async (onError?: (message: string) => void) => {
    setRemovingEdition(true);
    setMembershipError(null);
    try {
      const res = await removeEditionFromMyFestivalsAction(editionId);
      if (!res.ok) {
        setMembershipError(res.error);
        onError?.(res.error);
        return false;
      }
      setInMyFestivals(false);
      router.refresh();
      return true;
    } catch {
      setMembershipError(dict.common.unexpectedError);
      onError?.(dict.common.unexpectedError);
      return false;
    } finally {
      setRemovingEdition(false);
    }
  };

  return {
    inMyFestivals,
    addingEdition,
    removingEdition,
    membershipError,
    setMembershipError,
    handleAddToMyFestivals,
    handleRemoveFromMyFestivals,
  };
}
