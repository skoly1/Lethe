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
      journal_carries: {
        Row: {
          created_at: string
          due_on: string
          id: string
          persona_version: string
          resolution_request_id: string | null
          resolved_at: string | null
          response_source_id: string | null
          source_id: string
          source_revision: number
          status: string
          step_text: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          due_on: string
          id?: string
          persona_version: string
          resolution_request_id?: string | null
          resolved_at?: string | null
          response_source_id?: string | null
          source_id: string
          source_revision: number
          status?: string
          step_text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          due_on?: string
          id?: string
          persona_version?: string
          resolution_request_id?: string | null
          resolved_at?: string | null
          response_source_id?: string | null
          source_id?: string
          source_revision?: number
          status?: string
          step_text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_carries_response_source_id_user_id_fkey"
            columns: ["response_source_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "journal_carries_source_id_user_id_fkey"
            columns: ["source_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sources"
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
          search_document: unknown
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
          search_document?: unknown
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
          search_document?: unknown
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
      recommendation_context_items: {
        Row: {
          created_at: string
          effect: string | null
          explanation: string | null
          id: string
          importance: number | null
          item_type: string
          memory_id: string | null
          occurred_at: string
          position: number
          prior_recommendation_id: string | null
          recommendation_id: string
          score: number
          selection_reason: string
          snapshot_excerpt: string
          snapshot_title: string
          source_id: string | null
          source_revision: number | null
          used: boolean
          user_id: string
        }
        Insert: {
          created_at?: string
          effect?: string | null
          explanation?: string | null
          id?: string
          importance?: number | null
          item_type: string
          memory_id?: string | null
          occurred_at: string
          position: number
          prior_recommendation_id?: string | null
          recommendation_id: string
          score: number
          selection_reason: string
          snapshot_excerpt: string
          snapshot_title: string
          source_id?: string | null
          source_revision?: number | null
          used?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          effect?: string | null
          explanation?: string | null
          id?: string
          importance?: number | null
          item_type?: string
          memory_id?: string | null
          occurred_at?: string
          position?: number
          prior_recommendation_id?: string | null
          recommendation_id?: string
          score?: number
          selection_reason?: string
          snapshot_excerpt?: string
          snapshot_title?: string
          source_id?: string | null
          source_revision?: number | null
          used?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recommendation_context_items_memory_id_user_id_fkey"
            columns: ["memory_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memories"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "recommendation_context_items_prior_recommendation_id_user__fkey"
            columns: ["prior_recommendation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "recommendation_context_items_recommendation_id_user_id_fkey"
            columns: ["recommendation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "recommendation_context_items_source_id_user_id_fkey"
            columns: ["source_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id", "user_id"]
          },
        ]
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
          ai_model: string | null
          ai_provider: string
          answer: string
          brain_enabled: boolean
          client_request_id: string | null
          created_at: string
          id: string
          next_steps: Json
          persona_version: string | null
          profile_variant: string
          question: string
          search_document: unknown
          summary: string
          title: string
          uncertainties: Json
          user_id: string
        }
        Insert: {
          ai_model?: string | null
          ai_provider?: string
          answer: string
          brain_enabled?: boolean
          client_request_id?: string | null
          created_at?: string
          id?: string
          next_steps?: Json
          persona_version?: string | null
          profile_variant: string
          question: string
          search_document?: unknown
          summary: string
          title: string
          uncertainties?: Json
          user_id: string
        }
        Update: {
          ai_model?: string | null
          ai_provider?: string
          answer?: string
          brain_enabled?: boolean
          client_request_id?: string | null
          created_at?: string
          id?: string
          next_steps?: Json
          persona_version?: string | null
          profile_variant?: string
          question?: string
          search_document?: unknown
          summary?: string
          title?: string
          uncertainties?: Json
          user_id?: string
        }
        Relationships: []
      }
      sources: {
        Row: {
          client_request_id: string | null
          content: string | null
          content_revision: number
          created_at: string
          id: string
          metadata: Json
          reflected_revision: number | null
          reflection: Json | null
          reflection_context: Json | null
          reflection_request_id: string | null
          reflection_started_at: string | null
          search_document: unknown
          source_date: string | null
          source_type: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          client_request_id?: string | null
          content?: string | null
          content_revision?: number
          created_at?: string
          id?: string
          metadata?: Json
          reflected_revision?: number | null
          reflection?: Json | null
          reflection_context?: Json | null
          reflection_request_id?: string | null
          reflection_started_at?: string | null
          search_document?: unknown
          source_date?: string | null
          source_type?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          client_request_id?: string | null
          content?: string | null
          content_revision?: number
          created_at?: string
          id?: string
          metadata?: Json
          reflected_revision?: number | null
          reflection?: Json | null
          reflection_context?: Json | null
          reflection_request_id?: string | null
          reflection_started_at?: string | null
          search_document?: unknown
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
      claim_journal_reflection: {
        Args: {
          p_request_id: string
          p_source_id: string
          p_source_revision: number
        }
        Returns: string
      }
      create_journal_carry: {
        Args: {
          p_due_on: string
          p_source_id: string
          p_source_revision: number
        }
        Returns: {
          created_at: string
          due_on: string
          id: string
          persona_version: string
          resolution_request_id: string | null
          resolved_at: string | null
          response_source_id: string | null
          source_id: string
          source_revision: number
          status: string
          step_text: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "journal_carries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_journal_entry: {
        Args: {
          p_client_request_id: string
          p_content: string
          p_source_date: string
          p_title: string
        }
        Returns: {
          client_request_id: string | null
          content: string | null
          content_revision: number
          created_at: string
          id: string
          metadata: Json
          reflected_revision: number | null
          reflection: Json | null
          reflection_context: Json | null
          reflection_request_id: string | null
          reflection_started_at: string | null
          search_document: unknown
          source_date: string | null
          source_type: string
          title: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "sources"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      import_memory_batch: {
        Args: { p_memories: Json; p_source: Json }
        Returns: {
          memory_ids: string[]
          source_id: string
        }[]
      }
      recall_brain_context: {
        Args: {
          p_advice_limit?: number
          p_journal_limit?: number
          p_pinned_source_ids?: string[]
          p_query: string
        }
        Returns: {
          authority: string
          context_id: string
          excerpt: string
          item_id: string
          item_type: string
          occurred_at: string
          score: number
          selection_reason: string
          source_revision: number | null
          title: string
        }[]
      }
      record_brain_recommendation: {
        Args: {
          p_ai_provider: string
          p_context_items: Json
          p_question: string
          p_recommendation: Json
        }
        Returns: string
      }
      record_brain_recommendation_idempotent: {
        Args: {
          p_ai_model: string
          p_ai_provider: string
          p_context_items: Json
          p_persona_version: string
          p_question: string
          p_recommendation: Json
          p_request_id: string
        }
        Returns: string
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
      release_journal_reflection_claim: {
        Args: { p_request_id: string; p_source_id: string }
        Returns: boolean
      }
      resolve_journal_carry: {
        Args: {
          p_action: string
          p_carry_id: string
          p_client_request_id: string
          p_response: string | null
          p_source_date: string | null
        }
        Returns: Json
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
