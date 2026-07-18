export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      crossings: {
        Row: {
          comparison: Json
          created_at: string
          id: string
          kept_recommendation_id: string | null
          question: string
          released_memory_ids: string[]
          released_recommendation_id: string | null
          sensitivity_score: number
          user_id: string
        }
        Insert: {
          comparison: Json
          created_at?: string
          id?: string
          kept_recommendation_id?: string | null
          question: string
          released_memory_ids?: string[]
          released_recommendation_id?: string | null
          sensitivity_score: number
          user_id: string
        }
        Update: {
          comparison?: Json
          created_at?: string
          id?: string
          kept_recommendation_id?: string | null
          question?: string
          released_memory_ids?: string[]
          released_recommendation_id?: string | null
          sensitivity_score?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crossings_kept_recommendation_id_user_id_fkey"
            columns: ["kept_recommendation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "crossings_released_recommendation_id_user_id_fkey"
            columns: ["released_recommendation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      memories: {
        Row: {
          claim: string
          confidence: number
          context: string | null
          created_at: string
          detail: string
          first_seen_at: string | null
          id: string
          kind: string
          last_confirmed_at: string | null
          review_at: string | null
          rewritten_from_id: string | null
          status: string
          temporal_scope: string
          updated_at: string
          user_id: string
        }
        Insert: {
          claim: string
          confidence?: number
          context?: string | null
          created_at?: string
          detail?: string
          first_seen_at?: string | null
          id?: string
          kind: string
          last_confirmed_at?: string | null
          review_at?: string | null
          rewritten_from_id?: string | null
          status?: string
          temporal_scope?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          claim?: string
          confidence?: number
          context?: string | null
          created_at?: string
          detail?: string
          first_seen_at?: string | null
          id?: string
          kind?: string
          last_confirmed_at?: string | null
          review_at?: string | null
          rewritten_from_id?: string | null
          status?: string
          temporal_scope?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memories_rewritten_from_id_user_id_fkey"
            columns: ["rewritten_from_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memories"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      memory_events: {
        Row: {
          action: string
          after_data: Json | null
          before_data: Json | null
          created_at: string
          id: string
          memory_id: string
          user_id: string
        }
        Insert: {
          action: string
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          id?: string
          memory_id: string
          user_id: string
        }
        Update: {
          action?: string
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          id?: string
          memory_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memory_events_memory_id_user_id_fkey"
            columns: ["memory_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memories"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      memory_evidence: {
        Row: {
          created_at: string
          excerpt: string
          id: string
          memory_id: string
          observed_at: string | null
          relationship: string
          source_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          excerpt: string
          id?: string
          memory_id: string
          observed_at?: string | null
          relationship?: string
          source_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          excerpt?: string
          id?: string
          memory_id?: string
          observed_at?: string | null
          relationship?: string
          source_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memory_evidence_memory_id_user_id_fkey"
            columns: ["memory_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memories"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "memory_evidence_source_id_user_id_fkey"
            columns: ["source_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          onboarding_completed: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
          onboarding_completed?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          onboarding_completed?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      recommendation_influences: {
        Row: {
          direction: string
          explanation: string
          id: string
          importance: number
          memory_id: string
          recommendation_id: string
          user_id: string
        }
        Insert: {
          direction: string
          explanation: string
          id?: string
          importance: number
          memory_id: string
          recommendation_id: string
          user_id: string
        }
        Update: {
          direction?: string
          explanation?: string
          id?: string
          importance?: number
          memory_id?: string
          recommendation_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recommendation_influences_memory_id_user_id_fkey"
            columns: ["memory_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memories"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "recommendation_influences_recommendation_id_user_id_fkey"
            columns: ["recommendation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      recommendations: {
        Row: {
          answer: string
          created_at: string
          id: string
          next_steps: Json
          profile_variant: string
          question: string
          summary: string
          title: string
          uncertainties: Json
          user_id: string
        }
        Insert: {
          answer: string
          created_at?: string
          id?: string
          next_steps?: Json
          profile_variant: string
          question: string
          summary: string
          title: string
          uncertainties?: Json
          user_id: string
        }
        Update: {
          answer?: string
          created_at?: string
          id?: string
          next_steps?: Json
          profile_variant?: string
          question?: string
          summary?: string
          title?: string
          uncertainties?: Json
          user_id?: string
        }
        Relationships: []
      }
      sources: {
        Row: {
          content: string | null
          content_revision: number
          created_at: string
          id: string
          metadata: Json
          reflected_revision: number | null
          reflection: Json | null
          source_date: string | null
          source_type: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          content?: string | null
          content_revision?: number
          created_at?: string
          id?: string
          metadata?: Json
          reflected_revision?: number | null
          reflection?: Json | null
          source_date?: string | null
          source_type?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string | null
          content_revision?: number
          created_at?: string
          id?: string
          metadata?: Json
          reflected_revision?: number | null
          reflection?: Json | null
          source_date?: string | null
          source_type?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      attach_memory_batch: {
        Args: {
          p_memories: Json
          p_source_id: string
          p_source_revision: number
        }
        Returns: string[]
      }
      import_memory_batch: {
        Args: { p_memories: Json; p_source: Json }
        Returns: {
          memory_ids: string[]
          source_id: string
        }[]
      }
      record_crossing: {
        Args: {
          p_kept: Json
          p_question: string
          p_receipt: Json
          p_released: Json
          p_released_memory_ids: string[]
        }
        Returns: string
      }
      update_memory_with_event: {
        Args: {
          p_claim: string | null
          p_context: string | null
          p_context_is_set: boolean
          p_memory_id: string
          p_status: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
