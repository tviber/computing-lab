import { useSearchParams } from "@solidjs/router";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { SaveIndicator } from "../../../shared/lab/SaveIndicator";
import { StageRail } from "../../../shared/lab/StageRail";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { useDecodingLabController } from "../controller/useDecodingLabController.ts";
import { DecodingWorkspace } from "./DecodingWorkspace.tsx";
import "./decoding.css";

export function DecodingLabPage() {
  const [searchParams] = useSearchParams();
  const runtime = useLabRuntime();
  const controller = useDecodingLabController(() => ({
    scopeId: runtime.scopeId ?? "",
    ready: runtime.ready,
    userId: runtime.learnerId,
    stageLink: searchParams.stage,
    staff: runtime.freeNavigation,
  }));

  const railStages = () => controller.model.rail.core.map((entry) => entry.stage);

  return (
    <AppPageLayout
      class="decoding-lab decoding-workbench-page lab-shell-fill"
      topbar={
        <SaveIndicator
          onDiscardLocal={
            controller.model.feedback.conflictLocalAvailable
              ? controller.actions.discardConflictLocal
              : undefined
          }
          onRestoreLocal={
            controller.model.feedback.conflictLocalAvailable
              ? controller.actions.restoreConflictLocal
              : undefined
          }
          onRetrySync={controller.actions.retrySyncConflict}
          status={controller.model.feedback.saveStatus}
          unresolvedSyncConflict={controller.model.feedback.unresolvedSyncConflict}
        />
      }
      topbarProps={{
        subtitle: controller.model.stage?.englishTitle,
        title: labStageTitle("decoding", controller.model.stage?.title),
      }}
    >
      <LabPageShell
        collapsedLabel={
          controller.model.stage
            ? `证据 ${String(controller.model.stage.index).padStart(2, "0")}`
            : undefined
        }
        labId="decoding"
        rail={
          <StageRail
            label={labMetadata.decoding.title}
            onSelect={controller.actions.selectStage}
            passedStages={railStages()
              .filter((stage) => stage.passed)
              .map((stage) => stage.index)}
            stageIndex={controller.model.stage?.index ?? 1}
            stages={railStages()}
            unlocked={(item) =>
              railStages().some((stage) => stage.index === item.index && stage.unlocked)
            }
          />
        }
        resetControls={controller.resetControls}
      >
        <DecodingWorkspace
          actions={controller.actions}
          attempts={controller.attempts}
          model={controller.model}
          onHintOpen={controller.onHintOpen}
        />
      </LabPageShell>
    </AppPageLayout>
  );
}
