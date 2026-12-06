import { Link } from "react-router";
import { useTranslation } from "react-i18next";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="page page-narrow grid min-h-[70dvh] content-center justify-items-start gap-5">
      <h1 className="page-title">{t("notFound.title")}</h1>
      <p className="max-w-[44ch] text-lg text-muted">{t("notFound.body")}</p>
      <Link to="/" className="btn btn-primary">
        {t("notFound.cta")}
      </Link>
    </div>
  );
}
