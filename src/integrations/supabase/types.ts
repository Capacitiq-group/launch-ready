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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      album_media: {
        Row: {
          added_at: string
          added_by: string
          album_id: string
          media_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string
          album_id: string
          media_id: string
        }
        Update: {
          added_at?: string
          added_by?: string
          album_id?: string
          media_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "album_media_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "album_media_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_media_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
        ]
      }
      albums: {
        Row: {
          cover_media_id: string | null
          created_at: string
          created_by: string
          description: string
          id: string
          media_count: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cover_media_id?: string | null
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          media_count?: number
          title: string
          updated_at?: string
        }
        Update: {
          cover_media_id?: string | null
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          media_count?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "albums_cover_media_id_fkey"
            columns: ["cover_media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "albums_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      bingo_tiles: {
        Row: {
          color: string
          done_by: string | null
          font: string | null
          goal: string
          icon: string | null
          image_path: string | null
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          done_by?: string | null
          font?: string | null
          goal?: string
          icon?: string | null
          image_path?: string | null
          position: number
          updated_at?: string
        }
        Update: {
          color?: string
          done_by?: string | null
          font?: string | null
          goal?: string
          icon?: string | null
          image_path?: string | null
          position?: number
          updated_at?: string
        }
        Relationships: []
      }
      countdowns: {
        Row: {
          day: string
          id: string
          title: string
          yearly: boolean
        }
        ComputedFields: never
        Insert: {
          day: string
          id?: string
          title: string
          yearly?: boolean
        }
        Update: {
          day?: string
          id?: string
          title?: string
          yearly?: boolean
        }
        Relationships: []
      }
      deleted_message_bodies: {
        Row: {
          body: string
          message_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          message_id: string
        }
        Update: {
          body?: string
          message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deleted_message_bodies_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      email_logs: {
        Row: {
          created_at: string
          email: string
          id: string
          ip: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          ip?: string
          kind: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          ip?: string
          kind?: string
        }
        Relationships: []
      }
      invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          display_name: string
          email: string
          id: string
          invited_by: string | null
          role: string
          status: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          display_name: string
          email: string
          id?: string
          invited_by?: string | null
          role?: string
          status?: string
          username?: string | null
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          display_name?: string
          email?: string
          id?: string
          invited_by?: string | null
          role?: string
          status?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      media_items: {
        Row: {
          caption: string
          context: string
          created_at: string
          duration_seconds: number | null
          height: number | null
          id: string
          kind: string
          mime_type: string
          owner_id: string
          size_bytes: number
          storage_path: string
          thumbnail_path: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          caption?: string
          context?: string
          created_at?: string
          duration_seconds?: number | null
          height?: number | null
          id?: string
          kind: string
          mime_type: string
          owner_id: string
          size_bytes: number
          storage_path: string
          thumbnail_path?: string | null
          width?: number | null
        }
        Update: {
          caption?: string
          context?: string
          created_at?: string
          duration_seconds?: number | null
          height?: number | null
          id?: string
          kind?: string
          mime_type?: string
          owner_id?: string
          size_bytes?: number
          storage_path?: string
          thumbnail_path?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "media_items_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      member_preferences: {
        Row: {
          desktop_notifications: boolean
          notify_albums: boolean
          notify_media: boolean
          notify_messages: boolean
          notify_reactions: boolean
          notify_replies: boolean
          sound_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          desktop_notifications?: boolean
          notify_albums?: boolean
          notify_media?: boolean
          notify_messages?: boolean
          notify_reactions?: boolean
          notify_replies?: boolean
          sound_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          desktop_notifications?: boolean
          notify_albums?: boolean
          notify_media?: boolean
          notify_messages?: boolean
          notify_reactions?: boolean
          notify_replies?: boolean
          sound_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      member_read_state: {
        Row: {
          last_message_id: string | null
          last_read_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_message_id?: string | null
          last_read_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          last_message_id?: string | null
          last_read_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_read_state_last_message_id_fkey"
            columns: ["last_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_read_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      members: {
        Row: {
          avatar_path: string | null
          created_at: string
          display_name: string
          role: string
          updated_at: string
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_path?: string | null
          created_at?: string
          display_name: string
          role?: string
          updated_at?: string
          user_id: string
          username?: string | null
        }
        Update: {
          avatar_path?: string | null
          created_at?: string
          display_name?: string
          role?: string
          updated_at?: string
          user_id?: string
          username?: string | null
        }
        Relationships: []
      }
      message_media: {
        Row: {
          media_id: string
          message_id: string
          position: number
        }
        ComputedFields: never
        Insert: {
          media_id: string
          message_id: string
          position?: number
        }
        Update: {
          media_id?: string
          message_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "message_media_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_media_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_pins: {
        Row: {
          duration_label: string | null
          expires_at: string | null
          id: string
          message_id: string
          pinned_at: string
          pinned_by: string
        }
        ComputedFields: never
        Insert: {
          duration_label?: string | null
          expires_at?: string | null
          id?: string
          message_id: string
          pinned_at?: string
          pinned_by: string
        }
        Update: {
          duration_label?: string | null
          expires_at?: string | null
          id?: string
          message_id?: string
          pinned_at?: string
          pinned_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_pins_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          client_ref: string | null
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          reply_to_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          client_ref?: string | null
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          reply_to_id?: string | null
          user_id: string
        }
        Update: {
          body?: string
          client_ref?: string | null
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          reply_to_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string | null
          album_id: string | null
          created_at: string
          emoji: string | null
          id: string
          media_id: string | null
          message_id: string | null
          preview: string
          read_at: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          album_id?: string | null
          created_at?: string
          emoji?: string | null
          id?: string
          media_id?: string | null
          message_id?: string | null
          preview?: string
          read_at?: string | null
          type: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          album_id?: string | null
          created_at?: string
          emoji?: string | null
          id?: string
          media_id?: string | null
          message_id?: string | null
          preview?: string
          read_at?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "notifications_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      outing_contributions: {
        Row: {
          amount: number
          id: string
          note: string | null
          outing_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          id?: string
          note?: string | null
          outing_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          id?: string
          note?: string | null
          outing_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "outing_contributions_outing_id_fkey"
            columns: ["outing_id"]
            isOneToOne: false
            referencedRelation: "outings"
            referencedColumns: ["id"]
          },
        ]
      }
      outing_costs: {
        Row: {
          amount: number
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          is_completed: boolean
          label: string
          outing_id: string
          paid_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          is_completed?: boolean
          label: string
          outing_id: string
          paid_by?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          is_completed?: boolean
          label?: string
          outing_id?: string
          paid_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outing_costs_outing_id_fkey"
            columns: ["outing_id"]
            isOneToOne: false
            referencedRelation: "outings"
            referencedColumns: ["id"]
          },
        ]
      }
      outing_itinerary: {
        Row: {
          created_at: string
          done_at: string | null
          done_by: string | null
          id: string
          is_done: boolean
          location: string | null
          notes: string | null
          outing_id: string
          scheduled_time: string | null
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          id?: string
          is_done?: boolean
          location?: string | null
          notes?: string | null
          outing_id: string
          scheduled_time?: string | null
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          id?: string
          is_done?: boolean
          location?: string | null
          notes?: string | null
          outing_id?: string
          scheduled_time?: string | null
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outing_itinerary_outing_id_fkey"
            columns: ["outing_id"]
            isOneToOne: false
            referencedRelation: "outings"
            referencedColumns: ["id"]
          },
        ]
      }
      outings: {
        Row: {
          created_at: string
          created_by: string | null
          destination: string | null
          end_at: string | null
          id: string
          notes: string | null
          start_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          destination?: string | null
          end_at?: string | null
          id?: string
          notes?: string | null
          start_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          destination?: string | null
          end_at?: string | null
          id?: string
          notes?: string | null
          start_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      poll_votes: {
        Row: {
          choice: number
          poll_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          choice: number
          poll_id: string
          user_id?: string
        }
        Update: {
          choice?: number
          poll_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
        ]
      }
      polls: {
        Row: {
          allow_multiple: boolean
          created_at: string
          created_by: string
          id: string
          options: string[]
          question: string
        }
        ComputedFields: never
        Insert: {
          allow_multiple?: boolean
          created_at?: string
          created_by?: string
          id?: string
          options: string[]
          question: string
        }
        Update: {
          allow_multiple?: boolean
          created_at?: string
          created_by?: string
          id?: string
          options?: string[]
          question?: string
        }
        Relationships: []
      }
      prayer_hearts: {
        Row: {
          prayer_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          prayer_id: string
          user_id?: string
        }
        Update: {
          prayer_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prayer_hearts_prayer_id_fkey"
            columns: ["prayer_id"]
            isOneToOne: false
            referencedRelation: "prayers"
            referencedColumns: ["id"]
          },
        ]
      }
      prayers: {
        Row: {
          answered: boolean
          body: string
          created_at: string
          id: string
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answered?: boolean
          body: string
          created_at?: string
          id?: string
          kind: string
          user_id?: string
        }
        Update: {
          answered?: boolean
          body?: string
          created_at?: string
          id?: string
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wishlist_items: {
        Row: {
          color: string | null
          created_at: string
          description: string | null
          id: string
          image_path: string | null
          link_url: string | null
          owner_id: string
          price: number | null
          size: string | null
          store: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_path?: string | null
          link_url?: string | null
          owner_id: string
          price?: number | null
          size?: string | null
          store?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_path?: string | null
          link_url?: string | null
          owner_id?: string
          price?: number | null
          size?: string | null
          store?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invitation: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      delete_media: {
        Args: { p_media_ids: string[] }
        Returns: {
          media_id: string
          storage_path: string
          thumbnail_path: string
        }[]
      }
      delete_message: {
        Args: { p_message_id: string }
        Returns: {
          media_id: string
          storage_path: string
          thumbnail_path: string
        }[]
      }
      delete_outing: { Args: { p_id: string }; Returns: undefined }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      mark_read: { Args: { p_message_id: string }; Returns: undefined }
      post_message: {
        Args: {
          p_body: string
          p_client_ref: string
          p_media_ids?: string[]
          p_reply_to_id?: string
        }
        Returns: {
          body: string
          client_ref: string | null
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          reply_to_id: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      restore_message: { Args: { p_message_id: string }; Returns: string }
      service_email_exists: { Args: { p_email: string }; Returns: boolean }
      service_require_role: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      service_user_id_by_email: { Args: { p_email: string }; Returns: string }
      soft_delete_message: {
        Args: { p_message_id: string }
        Returns: undefined
      }
      unread_count: { Args: Record<PropertyKey, never>; Returns: number }
    }
    Enums: {
      app_role: "admin" | "member"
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
    Enums: {
      app_role: ["admin", "member"],
    },
  },
} as const
