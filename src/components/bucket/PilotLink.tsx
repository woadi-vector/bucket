import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { myInviteLink } from "@/lib/bucket/home-fns";

/** Settings card on the pilot: the person's own link, to open the same budget somewhere else. */
export function MyLinkCard() {
  const [link, setLink] = useState<string | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    myInviteLink()
      .then(setLink)
      .catch(() => setLink(null));
  }, []);

  if (link === undefined) return null;

  return (
    <div className="mt-4 border-t border-border pt-4">
      <p className="text-sm font-medium">Your link</p>
      <p className="text-xs text-muted-foreground">
        Open it on another phone or computer to see this same budget. It works like a key, so keep
        it to yourself.
      </p>
      {link ? (
        <div className="mt-3 flex gap-2">
          <Input
            readOnly
            value={link}
            aria-label="Your link"
            className="h-10 flex-1 rounded-lg text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button
            variant="outline"
            className="h-10 rounded-lg gap-1.5"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">
          This device can't show it. Use the link from the text you were sent.
        </p>
      )}
    </div>
  );
}

/**
 * On the invite-only screen: paste the link instead of tapping it.
 *
 * An app added to an iPhone home screen keeps its own sign-in, apart from Safari, so a link
 * tapped in a text opens Safari and the home screen icon still shows this screen. Pasting the
 * link here signs the home screen app in.
 */
export function PasteLink() {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const token = text.match(/join\/([A-Za-z0-9_-]{20,100})/)?.[1];

  return (
    <form
      className="mt-6 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        if (!token) {
          setBad(true);
          return;
        }
        window.location.href = `/join/${token}`;
      }}
    >
      <label htmlFor="paste-link" className="text-sm font-medium">
        Have your link? Paste it here
      </label>
      <div className="mt-2 flex gap-2">
        <Input
          id="paste-link"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setBad(false);
          }}
          placeholder="https://…/join/…"
          className="h-11 flex-1 rounded-xl"
          autoComplete="off"
        />
        <Button type="submit" className="h-11 rounded-xl px-4">
          Open
        </Button>
      </div>
      {bad && (
        <p className="mt-1.5 text-xs text-destructive">
          That doesn't look like a Bucket link. Copy the whole link from your text and try again.
        </p>
      )}
    </form>
  );
}
