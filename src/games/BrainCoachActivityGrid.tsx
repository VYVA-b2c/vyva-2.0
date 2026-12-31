import { useBrainCoachNavigate as useNavigate } from "@/hooks/useBrainCoachNavigate";
import { CanonicalBrainCoachActivityCard } from "@/components/brain/CanonicalBrainCoachActivityCard";
import {
  getBrainCoachActivitiesForModule,
  getBrainCoachActivityPath,
  type BrainCoachModuleId,
  type BrainCoachActivityDefinition,
} from "./brainCoachCatalog";

type BrainCoachActivityGridProps = {
  moduleId: BrainCoachModuleId;
  extra?: BrainCoachActivityDefinition[];
  lightOnly?: boolean;
};

export default function BrainCoachActivityGrid({ moduleId, extra = [], lightOnly }: BrainCoachActivityGridProps) {
  const navigate = useNavigate();
  const activities = [...getBrainCoachActivitiesForModule(moduleId), ...extra];

  return (
    <div className={activities.length === 3 ? "grid gap-3 lg:grid-cols-3" : "grid gap-3 md:grid-cols-2"} data-scene-layout="activity_grid" data-card-layout="canonical-health-hub-grid">
      {activities.map((activity) => (
        <CanonicalBrainCoachActivityCard
          key={activity.id}
          activity={activity}
          lightOnly={lightOnly}
          onClick={() => navigate(extra.includes(activity) ? activity.route : getBrainCoachActivityPath(activity.id))}
        />
      ))}
    </div>
  );
}

