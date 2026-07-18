import { NextResponse } from "next/server";
import type { Recommendation } from "@/lib/lethe/types";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type RecommendationRow = {
  id: string;
  title: string;
  answer: string;
  summary: string;
  next_steps: Json;
  uncertainties: Json;
};

type InfluenceRow = {
  recommendation_id: string;
  memory_id: string;
  direction: string;
  importance: number;
  explanation: string;
};

function stringArray(value: Json): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function recommendationFromRow(
  row: RecommendationRow,
  influences: InfluenceRow[],
): Recommendation {
  return {
    title: row.title,
    summary: row.summary,
    recommendation: row.answer,
    nextSteps: stringArray(row.next_steps),
    uncertainties: stringArray(row.uncertainties),
    influences: influences
      .filter((influence) => influence.recommendation_id === row.id)
      .map((influence) => ({
        memoryId: influence.memory_id,
        direction: influence.direction as Recommendation["influences"][number]["direction"],
        importance: Number(influence.importance),
        explanation: influence.explanation,
      })),
  };
}

export async function GET() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Crossing history is unavailable because Supabase is not configured." },
      { status: 503 },
    );
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("crossings")
    .select(
      "id, question, sensitivity_score, comparison, created_at, released_memory_ids, kept_recommendation_id, released_recommendation_id",
    )
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    console.error("Crossing history lookup failed", error);
    return NextResponse.json({ error: "Crossing history could not be loaded." }, { status: 500 });
  }

  const recommendationIds = [
    ...new Set(
      (data ?? []).flatMap((crossing) =>
        [crossing.kept_recommendation_id, crossing.released_recommendation_id].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ),
  ];

  let recommendations: RecommendationRow[] = [];
  let influences: InfluenceRow[] = [];

  if (recommendationIds.length > 0) {
    const [recommendationsResult, influencesResult] = await Promise.all([
      supabase
        .from("recommendations")
        .select("id, title, answer, summary, next_steps, uncertainties")
        .eq("user_id", auth.user.id)
        .in("id", recommendationIds),
      supabase
        .from("recommendation_influences")
        .select("recommendation_id, memory_id, direction, importance, explanation")
        .eq("user_id", auth.user.id)
        .in("recommendation_id", recommendationIds),
    ]);

    if (recommendationsResult.error || influencesResult.error) {
      console.error(
        "Crossing recommendation history lookup failed",
        recommendationsResult.error ?? influencesResult.error,
      );
      return NextResponse.json(
        { error: "Crossing history could not be loaded." },
        { status: 500 },
      );
    }

    recommendations = (recommendationsResult.data ?? []) as RecommendationRow[];
    influences = (influencesResult.data ?? []) as InfluenceRow[];
  }

  const recommendationsById = new Map(
    recommendations.map((recommendation) => [
      recommendation.id,
      recommendationFromRow(recommendation, influences),
    ]),
  );

  return NextResponse.json({
    crossings: (data ?? []).map((crossing) => ({
      id: crossing.id,
      question: crossing.question,
      sensitivityScore: crossing.sensitivity_score,
      comparison: crossing.comparison,
      createdAt: crossing.created_at,
      releasedMemoryIds: crossing.released_memory_ids,
      kept: crossing.kept_recommendation_id
        ? (recommendationsById.get(crossing.kept_recommendation_id) ?? null)
        : null,
      released: crossing.released_recommendation_id
        ? (recommendationsById.get(crossing.released_recommendation_id) ?? null)
        : null,
    })),
  });
}
