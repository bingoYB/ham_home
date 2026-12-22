import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, confirm } from "@hamhome/ui";
import type { AIEndpointItem, UseAIEndpointsReturn } from "@/hooks/useAIEndpoints";
import { AddEndpointMenu } from "./AddEndpointMenu";
import { AIEndpointForm } from "./AIEndpointForm";
import { AIEndpointRow } from "./AIEndpointRow";

export type AIEndpointsCardProps = Pick<
  UseAIEndpointsReturn,
  "items" | "openId" | "canAdd" | "setOpenId" | "addEndpoint" | "setDefaultEndpoint" | "deleteEndpoint"
>;

/** The AI endpoints: a plain form while there is one, a list of forms with more. */
export function AIEndpointsCard({
  items,
  openId,
  canAdd,
  setOpenId,
  addEndpoint,
  setDefaultEndpoint,
  deleteEndpoint,
}: AIEndpointsCardProps) {
  const { t } = useTranslation(["common", "settings"]);

  const confirmDelete = async ({ endpoint, name }: AIEndpointItem) => {
    const confirmed = await confirm({
      title: t("settings:settings.ai.endpoints.deleteTitle", { name }),
      description: t("settings:settings.ai.endpoints.deleteDescription"),
      confirmText: t("common:common.delete"),
      cancelText: t("common:common.cancel"),
      variant: "destructive",
    });
    if (confirmed) await deleteEndpoint(endpoint.id);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle>{t("settings:settings.ai.title")}</CardTitle>
          <CardDescription>{t("settings:settings.ai.description")}</CardDescription>
        </div>
        <AddEndpointMenu disabled={!canAdd} onAdd={(provider) => void addEndpoint(provider)} />
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 1 ? (
          <AIEndpointForm key={items[0].endpoint.id} item={items[0]} isOnly />
        ) : (
          items.map((item) => (
            <AIEndpointRow
              key={item.endpoint.id}
              item={item}
              isOpen={openId === item.endpoint.id}
              onOpenChange={(open) => setOpenId(open ? item.endpoint.id : null)}
              onSetDefault={() => void setDefaultEndpoint(item.endpoint.id)}
              onDelete={() => void confirmDelete(item)}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}
