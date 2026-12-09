import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { decodeProfile } from "../lib/profile";
import { TOPIC_IDS } from "../lib/topics";
import { useProfile } from "../state/profile";
import { useToast } from "../state/toast";

/** Shown when someone opens a shared taste link: try their mix, or ignore it. */
export function TasteInvite() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { importCode } = useProfile();
  const toast = useToast();
  const code = params.get("taste");
  const parsed = useMemo(() => (code ? decodeProfile(code) : null), [code]);
  if (!code || !parsed?.weights) return null;

  const top = [...TOPIC_IDS]
    .sort((a, b) => parsed.weights![b] - parsed.weights![a])
    .filter((id) => parsed.weights![id] >= 0.5)
    .slice(0, 4)
    .map((id) => t(`topics.${id}`));

  const dismiss = () => {
    const next = new URLSearchParams(params);
    next.delete("taste");
    setParams(next, { replace: true });
  };

  return (
    <div className="invite" role="region" aria-label={t("invite.title")}>
      <p className="font-display text-[1.75rem] leading-tight">{t("invite.title")}</p>
      {top.length > 0 && <p className="mt-1 text-muted">{t("invite.mostly", { topics: top.join(", ") })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            if (importCode(code)) toast.show(t("mix.imported"));
            navigate("/", { replace: true });
          }}
        >
          {t("invite.use")}
        </button>
        <button type="button" className="btn" onClick={dismiss}>
          {t("invite.no")}
        </button>
      </div>
    </div>
  );
}
