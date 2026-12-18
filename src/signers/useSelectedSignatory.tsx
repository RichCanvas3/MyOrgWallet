import { useState } from "react";

export type SignatoryFactoryName =
  | "burnerSignatoryFactory"
  | "injectedProviderSignatoryFactory";

export const useSelectedSignatory = () => {
  const [selectedSignatoryFactoryName, setSelectedSignatoryFactoryName] =
    useState<SignatoryFactoryName | undefined>(undefined);

  return {
    selectedSignatoryFactoryName,
    setSelectedSignatoryFactoryName,
  };
};
