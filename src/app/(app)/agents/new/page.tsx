import { PageHeader } from "@/components/ui";
import { Wizard } from "@/components/wizard";

export default function NewAgentPage() {
  return (
    <>
      <PageHeader title="Criar novo agente" description="Configure em seis etapas. O Claude projeta o agente e o implanta direto no seu n8n." />
      <Wizard />
    </>
  );
}
