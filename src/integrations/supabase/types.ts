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
      blocked_visits: {
        Row: {
          action: string
          block_reason: string
          blocked: boolean
          city: string | null
          country: string | null
          created_at: string
          geo_provider: string | null
          geo_source: string | null
          id: string
          ip_address: string | null
          path: string | null
          postal_code: string | null
          referrer: string | null
          region: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          block_reason: string
          blocked?: boolean
          city?: string | null
          country?: string | null
          created_at?: string
          geo_provider?: string | null
          geo_source?: string | null
          id?: string
          ip_address?: string | null
          path?: string | null
          postal_code?: string | null
          referrer?: string | null
          region?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          block_reason?: string
          blocked?: boolean
          city?: string | null
          country?: string | null
          created_at?: string
          geo_provider?: string | null
          geo_source?: string | null
          id?: string
          ip_address?: string | null
          path?: string | null
          postal_code?: string | null
          referrer?: string | null
          region?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      download_attribution: {
        Row: {
          country: string | null
          created_at: string
          id: string
          landing_path: string | null
          publication_id: string | null
          publication_title: string | null
          referrer_host: string | null
          referrer_url: string | null
          session_id: string | null
          source_path: string | null
          utm_campaign: string | null
          utm_medium: string | null
          utm_source: string | null
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          id?: string
          landing_path?: string | null
          publication_id?: string | null
          publication_title?: string | null
          referrer_host?: string | null
          referrer_url?: string | null
          session_id?: string | null
          source_path?: string | null
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Update: {
          country?: string | null
          created_at?: string
          id?: string
          landing_path?: string | null
          publication_id?: string | null
          publication_title?: string | null
          referrer_host?: string | null
          referrer_url?: string | null
          session_id?: string | null
          source_path?: string | null
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Relationships: []
      }
      geo_block_cache: {
        Row: {
          city: string | null
          country: string | null
          fetched_at: string
          ip_address: string
          lookup_ok: boolean
          postal_code: string | null
          provider: string | null
          region: string | null
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string | null
          fetched_at?: string
          ip_address: string
          lookup_ok?: boolean
          postal_code?: string | null
          provider?: string | null
          region?: string | null
        }
        Update: {
          city?: string | null
          country?: string | null
          fetched_at?: string
          ip_address?: string
          lookup_ok?: boolean
          postal_code?: string | null
          provider?: string | null
          region?: string | null
        }
        Relationships: []
      }
      hidden_gem_editions: {
        Row: {
          content: NonNullable<Json>
          parsha_key: string
          question: string
          reading_date: string
          slug: string
          source_verified: boolean
          status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          parsha_key: string
          question: string
          reading_date: string
          slug: string
          source_verified?: boolean
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: NonNullable<Json>
          parsha_key?: string
          question?: string
          reading_date?: string
          slug?: string
          source_verified?: boolean
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      intro_video_events: {
        Row: {
          action: string
          created_at: string
          device_type: string
          error_code: string | null
          event_id: string
          id: string
          occurred_at: string
          placement: string
          play_id: string | null
          session_id: string
          traffic_class: string
          video: string
          visitor_id: string
          watched_seconds: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          device_type?: string
          error_code?: string | null
          event_id: string
          id?: string
          occurred_at: string
          placement?: string
          play_id?: string | null
          session_id: string
          traffic_class?: string
          video: string
          visitor_id: string
          watched_seconds?: number | null
        }
        Update: {
          action?: string
          created_at?: string
          device_type?: string
          error_code?: string | null
          event_id?: string
          id?: string
          occurred_at?: string
          placement?: string
          play_id?: string | null
          session_id?: string
          traffic_class?: string
          video?: string
          visitor_id?: string
          watched_seconds?: number | null
        }
        Relationships: []
      }
      maintenance_visits: {
        Row: {
          city: string | null
          classification: string
          country: string | null
          created_at: string
          device: string
          id: string
          path: string
          referrer_domain: string | null
          region: string | null
          visitor_key: string | null
          visitor_key_source: string | null
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          classification?: string
          country?: string | null
          created_at?: string
          device?: string
          id?: string
          path: string
          referrer_domain?: string | null
          region?: string | null
          visitor_key?: string | null
          visitor_key_source?: string | null
        }
        Update: {
          city?: string | null
          classification?: string
          country?: string | null
          created_at?: string
          device?: string
          id?: string
          path?: string
          referrer_domain?: string | null
          region?: string | null
          visitor_key?: string | null
          visitor_key_source?: string | null
        }
        Relationships: []
      }
      pdf_direct_route_daily: {
        Row: {
          day: string
          outcome: string
          publication_id: string
          request_class: string
          requests: number
          route: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          outcome: string
          publication_id: string
          request_class: string
          requests?: number
          route: string
          updated_at?: string
        }
        Update: {
          day?: string
          outcome?: string
          publication_id?: string
          request_class?: string
          requests?: number
          route?: string
          updated_at?: string
        }
        Relationships: []
      }
      site_maintenance: {
        Row: {
          enabled: boolean
          id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      vpn_audit_failures: {
        Row: {
          city: string | null
          country: string | null
          created_at: string
          decision: string
          detected_by: string[]
          error_category: string
          error_message: string | null
          id: string
          ip_address: string | null
          region: string | null
          request_path: string | null
          verdict: string | null
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string | null
          created_at?: string
          decision: string
          detected_by?: string[]
          error_category: string
          error_message?: string | null
          id?: string
          ip_address?: string | null
          region?: string | null
          request_path?: string | null
          verdict?: string | null
        }
        Update: {
          city?: string | null
          country?: string | null
          created_at?: string
          decision?: string
          detected_by?: string[]
          error_category?: string
          error_message?: string | null
          id?: string
          ip_address?: string | null
          region?: string | null
          request_path?: string | null
          verdict?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      record_pdf_direct_route: {
        Args: {
          p_day: string
          p_outcome: string
          p_publication_id: string
          p_request_class: string
          p_route: string
        }
        Returns: undefined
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
