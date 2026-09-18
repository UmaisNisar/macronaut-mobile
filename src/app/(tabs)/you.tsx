import { Screen } from "@/components/screen";
import { Sticker, StickerHeading } from "@/components/kit";

/** Being ported from the website next. */
export default function Placeholder() {
  return (
    <Screen label="Coming next" title="On its way">
      <Sticker>
        <StickerHeading emoji="🚧" title="Being built" hint="This tab is being carried over from the website." />
      </Sticker>
    </Screen>
  );
}
