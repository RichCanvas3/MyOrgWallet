import { TextField, MenuItem, Typography } from "@mui/material";
import type { SmartAccount } from "../context/faithnetSession";

type Props = {
  person: SmartAccount;
  organization?: (SmartAccount & { relationship: string }) | null;
  useOrganization: boolean;
  onChange(value: boolean): void;
};

export function WalletRecordSubject({
  person,
  organization,
  useOrganization,
  onChange,
}: Props) {
  if (organization?.relationship !== "steward")
    return (
      <Typography variant="body2">
        Subject and personal vault · {person.name || person.address}
      </Typography>
    );
  return (
    <TextField
      select
      size="small"
      label="Credential subject and vault"
      value={useOrganization ? "organization" : "personal"}
      onChange={(event) => onChange(event.target.value === "organization")}
    >
      <MenuItem value="personal">
        Individual · {person.name || person.address}
      </MenuItem>
      <MenuItem value="organization">
        Organization · {organization.name || organization.address}
      </MenuItem>
    </TextField>
  );
}
