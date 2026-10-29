import { Choice } from "@/components/SettingsUI";
import { zoneLabel, zoneOffsetLabel, zoneOptions } from "@iinone/core/timezone";

/**
 * Every zone the platform knows, in a native select.
 *
 * The list comes from `Intl.supportedValuesOf` rather than a curated shortlist:
 * a hand-kept list of "the ones that matter" is exactly what makes a product
 * unusable for whoever was left off it, and this one is certifying clients in
 * Dhaka, Lagos and Auckland.
 */
export function ZoneSelect({
  name = "timeZone",
  label = "Timezone",
  help,
  value,
  /** Text for the blank option. Omitted, the field is required to hold a zone. */
  inherit,
}: {
  name?: string;
  label?: string;
  help?: string;
  value?: string | null;
  inherit?: string;
}) {
  const now = new Date();
  const options: [string, string][] = zoneOptions().map((z) => [
    z,
    `${z.replace(/_/g, " ")} (${zoneOffsetLabel(z, now)})`,
  ]);

  return (
    <Choice
      name={name}
      label={label}
      help={help}
      defaultValue={value ?? ""}
      options={inherit ? [["", inherit], ...options] : options}
    />
  );
}

/** The one-line "you are reading this in…" note that sits above a diary. */
export const zoneNote = (zone: string, now: Date = new Date()) =>
  `Times shown in ${zoneLabel(zone, now)}`;
