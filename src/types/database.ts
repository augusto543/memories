/**
 * Tipos do schema do Supabase. Em produção, regere com:
 *   npx supabase gen types typescript --project-id <id> --schema public > src/types/database.ts
 *
 * O formato segue o padrão canônico do supabase-cli (incluindo o campo
 * __InternalSupabase e CompositeTypes/Enums com `{[_ in never]: never}`).
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "12";
  };
  public: {
    Tables: {
      couple_dreams: {
        Row: {
          space_id: string;
          id: string;
          couple_id: string | null;
          created_by: string;
          title: string;
          details: string | null;
          category: "viagem" | "encontro" | "aventura" | "projeto" | "outro";
          status: "sonho" | "planejado" | "realizado";
          target_date: string | null;
          completed_at: string | null;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          id?: string;
          couple_id?: string | null;
          created_by: string;
          title: string;
          details?: string | null;
          category?: "viagem" | "encontro" | "aventura" | "projeto" | "outro";
          status?: "sonho" | "planejado" | "realizado";
          target_date?: string | null;
          completed_at?: string | null;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          id?: string;
          couple_id?: string | null;
          created_by?: string;
          title?: string;
          details?: string | null;
          category?: "viagem" | "encontro" | "aventura" | "projeto" | "outro";
          status?: "sonho" | "planejado" | "realizado";
          target_date?: string | null;
          completed_at?: string | null;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      special_events: {
        Row: {
          space_id: string;
          id: string;
          user_id: string;
          couple_id: string | null;
          title: string;
          description: string | null;
          event_date: string;
          repeats_annually: boolean;
          remind_days_before: number | null;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          id?: string;
          user_id: string;
          couple_id?: string | null;
          title: string;
          description?: string | null;
          event_date: string;
          repeats_annually?: boolean;
          remind_days_before?: number | null;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          id?: string;
          user_id?: string;
          couple_id?: string | null;
          title?: string;
          description?: string | null;
          event_date?: string;
          repeats_annually?: boolean;
          remind_days_before?: number | null;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weekly_answers: {
        Row: {
          space_id: string;
          id: string;
          couple_id: string | null;
          user_id: string;
          week_start: string;
          content: string;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          id?: string;
          couple_id?: string | null;
          user_id: string;
          week_start: string;
          content: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          id?: string;
          couple_id?: string | null;
          user_id?: string;
          week_start?: string;
          content?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      couple_comments: {
        Row: {
          space_id: string;
          id: string;
          couple_id: string | null;
          answer_id: string;
          parent_id: string | null;
          user_id: string;
          content: string;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          id?: string;
          couple_id?: string | null;
          answer_id: string;
          parent_id?: string | null;
          user_id: string;
          content: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          id?: string;
          couple_id?: string | null;
          answer_id?: string;
          parent_id?: string | null;
          user_id?: string;
          content?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      spaces: {
        Row: {
          started_on: string | null;
          plan_id: string;
          id: string;
          name: string;
          cover_path: string | null;
          created_by: string;
          is_legacy: boolean;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          started_on?: string | null;
          plan_id?: string;
          id?: string;
          name: string;
          cover_path?: string | null;
          created_by: string;
          is_legacy?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          started_on?: string | null;
          plan_id?: string;
          id?: string;
          name?: string;
          cover_path?: string | null;
          created_by?: string;
          is_legacy?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      space_members: {
        Row: {
          space_id: string;
          user_id: string;
          role: "owner" | "member";
          joined_at: string;
          left_at: string | null;
          removed_by: string | null;
        };
        Insert: {
          space_id: string;
          user_id: string;
          role?: "owner" | "member";
          joined_at?: string;
          left_at?: string | null;
          removed_by?: string | null;
        };
        Update: {
          space_id?: string;
          user_id?: string;
          role?: "owner" | "member";
          joined_at?: string;
          left_at?: string | null;
          removed_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "space_members_space_id_fkey";
            columns: ["space_id"];
            isOneToOne: false;
            referencedRelation: "spaces";
            referencedColumns: ["id"];
          },
        ];
      };
      memory_perspectives: {
        Row: {
          allow_external_share: boolean;
          id: string;
          date_id: string;
          space_id: string;
          user_id: string;
          content: string;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          allow_external_share?: boolean;
          id?: string;
          date_id: string;
          space_id?: string;
          user_id?: string;
          content: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          allow_external_share?: boolean;
          id?: string;
          date_id?: string;
          space_id?: string;
          user_id?: string;
          content?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      couples: {
        Row: { id: string; created_by: string; created_at: string };
        Insert: { id?: string; created_by: string; created_at?: string };
        Update: { id?: string; created_by?: string; created_at?: string };
        Relationships: [];
      };
      couple_members: {
        Row: { couple_id: string; user_id: string; joined_at: string; share_previous: boolean };
        Insert: { couple_id: string; user_id: string; joined_at?: string; share_previous?: boolean };
        Update: { couple_id?: string; user_id?: string; joined_at?: string; share_previous?: boolean };
        Relationships: [];
      };
      couple_invites: {
        Row: { id: string; couple_id: string; created_by: string; token_hash: string; expires_at: string; accepted_by: string | null; accepted_at: string | null; revoked_at: string | null; created_at: string };
        Insert: { id?: string; couple_id: string; created_by: string; token_hash: string; expires_at: string; accepted_by?: string | null; accepted_at?: string | null; revoked_at?: string | null; created_at?: string };
        Update: { id?: string; couple_id?: string; created_by?: string; token_hash?: string; expires_at?: string; accepted_by?: string | null; accepted_at?: string | null; revoked_at?: string | null; created_at?: string };
        Relationships: [];
      };
      profiles: {
        Row: {
          birthday: string | null;
          id: string;
          email: string;
          full_name: string | null;
          avatar_url: string | null;
          partner_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          birthday?: string | null;
          id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          partner_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          birthday?: string | null;
          id?: string;
          email?: string;
          full_name?: string | null;
          avatar_url?: string | null;
          partner_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      dates: {
        Row: {
          space_id: string;
          is_deleted: boolean;
          deleted_at: string | null;
          id: string;
          user_id: string;
          title: string;
          description: string | null;
          location: string | null;
          rating: number | null;
          happened_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          user_id: string;
          title: string;
          description?: string | null;
          location?: string | null;
          rating?: number | null;
          happened_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          user_id?: string;
          title?: string;
          description?: string | null;
          location?: string | null;
          rating?: number | null;
          happened_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tags: {
        Row: {
          space_id: string;
          id: string;
          user_id: string;
          name: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          id?: string;
          user_id: string;
          name: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          id?: string;
          user_id?: string;
          name?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      date_tags: {
        Row: {
          is_deleted: boolean;
          deleted_at: string | null;
          id: string;
          date_id: string;
          tag_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          date_id: string;
          tag_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          date_id?: string;
          tag_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "date_tags_date_id_fkey";
            columns: ["date_id"];
            isOneToOne: false;
            referencedRelation: "dates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "date_tags_tag_id_fkey";
            columns: ["tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["id"];
          },
        ];
      };
      notes: {
        Row: {
          space_id: string;
          is_deleted: boolean;
          deleted_at: string | null;
          id: string;
          user_id: string;
          content: string;
          mood: "love" | "longing" | "joy" | "calm" | "nostalgia" | null;
          likes_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          space_id: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          user_id: string;
          content: string;
          mood?: "love" | "longing" | "joy" | "calm" | "nostalgia" | null;
          likes_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          space_id?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          user_id?: string;
          content?: string;
          mood?: "love" | "longing" | "joy" | "calm" | "nostalgia" | null;
          likes_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      photos: {
        Row: {
          share_externally: boolean;
          uploaded_by: string;
          is_deleted: boolean;
          deleted_at: string | null;
          id: string;
          date_id: string;
          storage_path: string;
          thumb_path: string | null;
          mime_type: string | null;
          size_bytes: number | null;
          thumb_size_bytes: number | null;
          original_size_bytes: number | null;
          content_hash: string | null;
          deleted_by: string | null;
          width: number | null;
          height: number | null;
          position: number;
          is_cover: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          share_externally?: boolean;
          uploaded_by?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          date_id: string;
          storage_path: string;
          thumb_path?: string | null;
          mime_type?: string | null;
          size_bytes?: number | null;
          thumb_size_bytes?: number | null;
          original_size_bytes?: number | null;
          content_hash?: string | null;
          deleted_by?: string | null;
          width?: number | null;
          height?: number | null;
          position?: number;
          is_cover?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          share_externally?: boolean;
          uploaded_by?: string;
          is_deleted?: boolean;
          deleted_at?: string | null;
          id?: string;
          date_id?: string;
          storage_path?: string;
          thumb_path?: string | null;
          mime_type?: string | null;
          size_bytes?: number | null;
          thumb_size_bytes?: number | null;
          original_size_bytes?: number | null;
          content_hash?: string | null;
          deleted_by?: string | null;
          width?: number | null;
          height?: number | null;
          position?: number;
          is_cover?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "photos_date_id_fkey";
            columns: ["date_id"];
            isOneToOne: false;
            referencedRelation: "dates";
            referencedColumns: ["id"];
          },
        ];
      };
      plans: {
        Row: {
          id: string;
          name: string;
          limits: Json;
          is_default: boolean;
          created_at: string;
        };
        Insert: {
          id: string;
          name: string;
          limits: Json;
          is_default?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          limits?: Json;
          is_default?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      time_capsules: {
        Row: {
          id: string;
          space_id: string;
          created_by: string;
          title: string;
          description: string | null;
          cover_path: string | null;
          mode: "self" | "partner" | "together";
          recipient_id: string | null;
          secret_contributions: boolean;
          status: "draft" | "collecting" | "sealed" | "opened" | "archived" | "cancelled";
          opens_at: string;
          notify_days_before: number;
          notify_on_contribution: boolean;
          sealed_at: string | null;
          first_opened_at: string | null;
          archived_at: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          space_id: string;
          created_by?: string;
          title: string;
          description?: string | null;
          cover_path?: string | null;
          mode: "self" | "partner" | "together";
          recipient_id?: string | null;
          secret_contributions?: boolean;
          status?: "draft" | "collecting" | "sealed" | "opened" | "archived" | "cancelled";
          opens_at: string;
          notify_days_before?: number;
          notify_on_contribution?: boolean;
          sealed_at?: string | null;
          first_opened_at?: string | null;
          archived_at?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          space_id?: string;
          created_by?: string;
          title?: string;
          description?: string | null;
          cover_path?: string | null;
          mode?: "self" | "partner" | "together";
          recipient_id?: string | null;
          secret_contributions?: boolean;
          status?: "draft" | "collecting" | "sealed" | "opened" | "archived" | "cancelled";
          opens_at?: string;
          notify_days_before?: number;
          notify_on_contribution?: boolean;
          sealed_at?: string | null;
          first_opened_at?: string | null;
          archived_at?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      time_capsule_items: {
        Row: {
          id: string;
          capsule_id: string;
          space_id: string;
          author_id: string;
          kind: "text" | "letter" | "photo" | "video" | "audio" | "memory";
          body: string | null;
          storage_path: string | null;
          mime_type: string | null;
          size_bytes: number | null;
          thumb_path: string | null;
          processing_status: "pending_processing" | "processing" | "ready" | "failed";
          transcoded: boolean;
          duration_seconds: number | null;
          date_id: string | null;
          position: number;
          allow_memory_use: boolean;
          withdrawn_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          capsule_id: string;
          space_id?: string;
          author_id?: string;
          kind: "text" | "letter" | "photo" | "video" | "audio" | "memory";
          body?: string | null;
          storage_path?: string | null;
          mime_type?: string | null;
          size_bytes?: number | null;
          thumb_path?: string | null;
          processing_status?: "pending_processing" | "processing" | "ready" | "failed";
          transcoded?: boolean;
          duration_seconds?: number | null;
          date_id?: string | null;
          position?: number;
          allow_memory_use?: boolean;
          withdrawn_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          capsule_id?: string;
          space_id?: string;
          author_id?: string;
          kind?: "text" | "letter" | "photo" | "video" | "audio" | "memory";
          body?: string | null;
          storage_path?: string | null;
          mime_type?: string | null;
          size_bytes?: number | null;
          duration_seconds?: number | null;
          date_id?: string | null;
          position?: number;
          allow_memory_use?: boolean;
          withdrawn_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      time_capsule_openings: {
        Row: {
          capsule_id: string;
          user_id: string;
          opened_at: string;
          feeling: string | null;
          feeling_updated_at: string | null;
        };
        Insert: {
          capsule_id: string;
          user_id: string;
          opened_at?: string;
          feeling?: string | null;
          feeling_updated_at?: string | null;
        };
        Update: {
          capsule_id?: string;
          user_id?: string;
          opened_at?: string;
          feeling?: string | null;
          feeling_updated_at?: string | null;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          space_id: string | null;
          kind: string;
          capsule_id: string | null;
          title: string;
          body: string | null;
          link: string | null;
          dedupe_key: string | null;
          created_at: string;
          read_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          space_id?: string | null;
          kind: string;
          capsule_id?: string | null;
          title: string;
          body?: string | null;
          link?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
          read_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          space_id?: string | null;
          kind?: string;
          capsule_id?: string | null;
          title?: string;
          body?: string | null;
          link?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
          read_at?: string | null;
        };
        Relationships: [];
      };
      card_presets: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          template_id: string;
          config: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          template_id: string;
          config: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          template_id?: string;
          config?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      set_space_started_on: { Args: { p_space_id: string; p_started_on: string | null }; Returns: boolean };
      seal_capsule: { Args: { p_capsule_id: string }; Returns: boolean };
      open_capsule: { Args: { p_capsule_id: string }; Returns: string };
      set_capsule_feeling: { Args: { p_capsule_id: string; p_feeling: string | null }; Returns: boolean };
      cancel_capsule: { Args: { p_capsule_id: string }; Returns: boolean };
      archive_capsule: { Args: { p_capsule_id: string }; Returns: boolean };
      remove_capsule_item: { Args: { p_item_id: string }; Returns: string[] };
      withdraw_my_capsule_items: { Args: { p_capsule_id: string }; Returns: string[] };
      capsule_content_summary: {
        Args: { p_capsule_id: string };
        Returns: { kind: string; author_id: string; items: number }[];
      };
      sync_capsule_notifications: { Args: Record<string, never>; Returns: number };
      mark_notifications_read: { Args: { p_ids: string[] | null }; Returns: number };
      find_space_photo_by_hash: {
        Args: { p_space_id: string; p_hash: string };
        Returns: {
          photo_id: string; date_id: string; storage_path: string; thumb_path: string | null;
          width: number | null; height: number | null; size_bytes: number | null;
        }[];
      };
      reserve_storage: { Args: { p_space_id: string; p_bytes: number; p_kind: string }; Returns: Json };
      release_storage_reservation: { Args: { p_id: string }; Returns: undefined };
      space_storage_summary: { Args: { p_space_id: string }; Returns: Json };
      space_largest_photos: {
        Args: { p_space_id: string; p_limit?: number };
        Returns: {
          photo_id: string; date_id: string; date_title: string; bytes: number; created_at: string;
        }[];
      };
      list_space_trash: {
        Args: { p_space_id: string };
        Returns: {
          kind: "memory" | "photo"; id: string; date_id: string; title: string | null;
          thumb_path: string | null; deleted_at: string; deleted_by: string | null;
          deleted_by_name: string | null; restore_until: string; can_restore: boolean;
        }[];
      };
      restore_my_date: { Args: { p_date_id: string }; Returns: boolean };
      restore_photo: { Args: { p_photo_id: string }; Returns: boolean };
      track_event: { Args: { p_event: string; p_space_id: string | null; p_props: Json }; Returns: undefined };
      space_plan_limit: { Args: { p_space_id: string; p_key: string }; Returns: number | null };
      soft_delete_couple_dream: { Args: { p_dream_id: string }; Returns: boolean };
      soft_delete_my_special_event: { Args: { p_event_id: string }; Returns: boolean };
      soft_delete_my_weekly_answer: { Args: { p_answer_id: string }; Returns: boolean };
      soft_delete_my_comment: { Args: { p_comment_id: string }; Returns: boolean };
      soft_delete_my_note: { Args: { p_note_id: string }; Returns: boolean };
      soft_delete_my_date: { Args: { p_date_id: string }; Returns: boolean };
      soft_delete_my_photo: { Args: { p_photo_id: string }; Returns: boolean };
      soft_delete_my_perspective: { Args: { p_perspective_id: string }; Returns: boolean };
      like_note: { Args: { p_note_id: string }; Returns: number | null };
      set_date_tags: { Args: { p_date_id: string; p_tag_names: string[] }; Returns: undefined };
      create_space: { Args: { p_name: string }; Returns: string };
      update_space: {
        Args: { p_space_id: string; p_name: string; p_cover_path: string | null };
        Returns: boolean;
      };
      get_space_members: {
        Args: { p_space_id: string };
        Returns: {
          user_id: string;
          full_name: string | null;
          avatar_url: string | null;
          role: "owner" | "member";
          joined_at: string;
          left_at: string | null;
          birthday: string | null;
        }[];
      };
      create_space_invite: { Args: { p_space_id: string; p_token_hash: string }; Returns: string };
      get_space_invite_preview: {
        Args: { p_token_hash: string };
        Returns: {
          space_name: string;
          inviter_name: string;
          is_valid: boolean;
          already_member: boolean;
        }[];
      };
      accept_space_invite: { Args: { p_token_hash: string }; Returns: string };
      list_space_invites: {
        Args: { p_space_id: string };
        Returns: {
          id: string;
          created_at: string;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
          accepted_by: string | null;
        }[];
      };
      revoke_space_invite: { Args: { p_invite_id: string }; Returns: boolean };
      leave_space: { Args: { p_space_id: string }; Returns: boolean };
      remove_space_member: { Args: { p_space_id: string; p_user_id: string }; Returns: boolean };
      archive_space: { Args: { p_space_id: string }; Returns: boolean };
      move_legacy_records: {
        Args: {
          p_source: string;
          p_target: string;
          p_date_ids: string[];
          p_note_ids: string[];
          p_event_ids: string[];
        };
        Returns: { dates: number; notes: number; events: number };
      };
      create_date_with_relations: {
        Args: {
          p_space_id: string;
          p_title: string;
          p_description: string | null;
          p_location: string | null;
          p_rating: number | null;
          p_happened_at: string | null;
          p_tag_names: string[] | null;
          p_photo_paths: string[] | null;
        };
        Returns: string;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

// Atalhos -------------------------------------------------------------------
export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type InsertDto<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type UpdateDto<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

export type DateRow    = Tables<"dates">;
export type PhotoRow   = Tables<"photos">;
export type TagRow     = Tables<"tags">;
export type ProfileRow = Tables<"profiles">;
export type NoteRow    = Tables<"notes">;
export type SpecialEventRow = Tables<"special_events">;
export type WeeklyAnswerRow = Tables<"weekly_answers">;
export type CoupleCommentRow = Tables<"couple_comments">;
export type CoupleDreamRow = Tables<"couple_dreams">;
export type SpaceRow = Tables<"spaces">;
export type SpaceMemberRow = Tables<"space_members">;
export type MemoryPerspectiveRow = Tables<"memory_perspectives">;
export type TimeCapsuleRow = Tables<"time_capsules">;
export type TimeCapsuleItemRow = Tables<"time_capsule_items">;
export type TimeCapsuleOpeningRow = Tables<"time_capsule_openings">;
export type NotificationRow = Tables<"notifications">;
export type CardPresetRow = Tables<"card_presets">;
export type PlanRow = Tables<"plans">;
