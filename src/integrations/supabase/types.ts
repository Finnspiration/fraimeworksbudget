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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      bskat_rates: {
        Row: {
          belob: number
          betalt: number
          betalt_dato: string | null
          forfald: string | null
          id: number
          year: number
        }
        ComputedFields: never
        Insert: {
          belob?: number
          betalt?: number
          betalt_dato?: string | null
          forfald?: string | null
          id: number
          year?: number
        }
        Update: {
          belob?: number
          betalt?: number
          betalt_dato?: string | null
          forfald?: string | null
          id?: number
          year?: number
        }
        Relationships: []
      }
      budget_cost_rules: {
        Row: {
          budget_id: string | null
          created_at: string
          excluded_entry_ids: number[]
          id: string
          konto: number
          method: string
          note: string | null
          params: NonNullable<Json>
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          budget_id?: string | null
          created_at?: string
          excluded_entry_ids?: number[]
          id?: string
          konto: number
          method: string
          note?: string | null
          params?: NonNullable<Json>
          updated_at?: string
          year: number
        }
        Update: {
          budget_id?: string | null
          created_at?: string
          excluded_entry_ids?: number[]
          id?: string
          konto?: number
          method?: string
          note?: string | null
          params?: NonNullable<Json>
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_cost_rules_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_drivers: {
        Row: {
          budget_id: string | null
          count: number
          created_at: string
          duration_months: number
          id: string
          invoicing: string
          konto: number
          note: string | null
          price: number
          type: string
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          budget_id?: string | null
          count?: number
          created_at?: string
          duration_months?: number
          id?: string
          invoicing: string
          konto?: number
          note?: string | null
          price?: number
          type: string
          updated_at?: string
          year: number
        }
        Update: {
          budget_id?: string | null
          count?: number
          created_at?: string
          duration_months?: number
          id?: string
          invoicing?: string
          konto?: number
          note?: string | null
          price?: number
          type?: string
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_drivers_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_entries: {
        Row: {
          amount: number
          budget_id: string
          id: string
          konto: number
          month_index: number
          overridden: boolean
          source: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          budget_id: string
          id?: string
          konto: number
          month_index: number
          overridden?: boolean
          source?: string
        }
        Update: {
          amount?: number
          budget_id?: string
          id?: string
          konto?: number
          month_index?: number
          overridden?: boolean
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_entries_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_known_jobs: {
        Row: {
          amount: number
          budget_id: string | null
          created_at: string
          customer_name: string | null
          id: string
          included: boolean
          konto: number
          linked_offer_id: string | null
          missing_from_feed: boolean
          months: NonNullable<Json>
          needs_month: boolean
          offer_scope: string | null
          offer_status: string | null
          probability: number | null
          source: string
          source_id: string
          title: string
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          amount?: number
          budget_id?: string | null
          created_at?: string
          customer_name?: string | null
          id?: string
          included?: boolean
          konto?: number
          linked_offer_id?: string | null
          missing_from_feed?: boolean
          months?: NonNullable<Json>
          needs_month?: boolean
          offer_scope?: string | null
          offer_status?: string | null
          probability?: number | null
          source: string
          source_id: string
          title: string
          updated_at?: string
          year: number
        }
        Update: {
          amount?: number
          budget_id?: string | null
          created_at?: string
          customer_name?: string | null
          id?: string
          included?: boolean
          konto?: number
          linked_offer_id?: string | null
          missing_from_feed?: boolean
          months?: NonNullable<Json>
          needs_month?: boolean
          offer_scope?: string | null
          offer_status?: string | null
          probability?: number | null
          source?: string
          source_id?: string
          title?: string
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_known_jobs_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_salaries: {
        Row: {
          budget_id: string | null
          created_at: string
          from_month: number
          id: string
          konto: number
          method: string
          monthly_amount: number
          pct: number
          person: string
          threshold: number
          to_month: number
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          budget_id?: string | null
          created_at?: string
          from_month?: number
          id?: string
          konto: number
          method?: string
          monthly_amount?: number
          pct?: number
          person: string
          threshold?: number
          to_month?: number
          updated_at?: string
          year: number
        }
        Update: {
          budget_id?: string | null
          created_at?: string
          from_month?: number
          id?: string
          konto?: number
          method?: string
          monthly_amount?: number
          pct?: number
          person?: string
          threshold?: number
          to_month?: number
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_salaries_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          approvals: NonNullable<Json>
          created_at: string
          financial_context: NonNullable<Json>
          frozen: boolean
          id: string
          is_active: boolean
          is_reference: boolean
          name: string
          parent_id: string | null
          rule_snapshot: NonNullable<Json>
          scenario: string
          selected_for_approval: boolean
          settings: NonNullable<Json>
          status: string
          updated_at: string
          version: number
          year: number
        }
        ComputedFields: never
        Insert: {
          approvals?: NonNullable<Json>
          created_at?: string
          financial_context?: NonNullable<Json>
          frozen?: boolean
          id?: string
          is_active?: boolean
          is_reference?: boolean
          name: string
          parent_id?: string | null
          rule_snapshot?: NonNullable<Json>
          scenario: string
          selected_for_approval?: boolean
          settings?: NonNullable<Json>
          status?: string
          updated_at?: string
          version?: number
          year: number
        }
        Update: {
          approvals?: NonNullable<Json>
          created_at?: string
          financial_context?: NonNullable<Json>
          frozen?: boolean
          id?: string
          is_active?: boolean
          is_reference?: boolean
          name?: string
          parent_id?: string | null
          rule_snapshot?: NonNullable<Json>
          scenario?: string
          selected_for_approval?: boolean
          settings?: NonNullable<Json>
          status?: string
          updated_at?: string
          version?: number
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budgets_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      chart_of_accounts: {
        Row: {
          grp: string | null
          id: string
          label: string | null
          moms: string | null
          nr: number | null
          row_id: string | null
          row_type: string
          sort_order: number
          sum_formula: string | null
        }
        ComputedFields: never
        Insert: {
          grp?: string | null
          id?: string
          label?: string | null
          moms?: string | null
          nr?: number | null
          row_id?: string | null
          row_type: string
          sort_order: number
          sum_formula?: string | null
        }
        Update: {
          grp?: string | null
          id?: string
          label?: string | null
          moms?: string | null
          nr?: number | null
          row_id?: string | null
          row_type?: string
          sort_order?: number
          sum_formula?: string | null
        }
        Relationships: []
      }
      chat_channel_members: {
        Row: {
          channel_id: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          id?: string
          user_id: string
        }
        Update: {
          channel_id?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_channel_members_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "chat_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_channels: {
        Row: {
          closed: boolean
          context_label: string | null
          context_ref: string | null
          context_type: string | null
          created_at: string
          id: string
          is_direct: boolean
          is_thread: boolean
          name: string | null
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          context_label?: string | null
          context_ref?: string | null
          context_type?: string | null
          created_at?: string
          id?: string
          is_direct?: boolean
          is_thread?: boolean
          name?: string | null
        }
        Update: {
          closed?: boolean
          context_label?: string | null
          context_ref?: string | null
          context_type?: string | null
          created_at?: string
          id?: string
          is_direct?: boolean
          is_thread?: boolean
          name?: string | null
        }
        Relationships: []
      }
      chat_last_read: {
        Row: {
          channel_id: string
          last_read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          last_read_at?: string
          user_id: string
        }
        Update: {
          channel_id?: string
          last_read_at?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          channel_id: string
          content: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          content: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          channel_id?: string
          content?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "chat_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          contact_email: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          contact_email?: string | null
          created_at?: string
          id?: string
          name: string
          notes?: string | null
        }
        Update: {
          contact_email?: string | null
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
        }
        Relationships: []
      }
      economic_staging: {
        Row: {
          belob: number
          bilag: string | null
          dato: string | null
          entry_id: number
          faktura: string | null
          konto: number
          modkonto: number | null
          moms: string | null
          run_id: string
          tekst: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          belob?: number
          bilag?: string | null
          dato?: string | null
          entry_id: number
          faktura?: string | null
          konto: number
          modkonto?: number | null
          moms?: string | null
          run_id: string
          tekst?: string | null
          type?: string | null
        }
        Update: {
          belob?: number
          bilag?: string | null
          dato?: string | null
          entry_id?: number
          faktura?: string | null
          konto?: number
          modkonto?: number | null
          moms?: string | null
          run_id?: string
          tekst?: string | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "economic_staging_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "economic_sync_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_sync_runs: {
        Row: {
          added: number
          applied_at: string | null
          comparison: Json | null
          deleted: number
          error: string | null
          fetched: number
          finished_at: string | null
          id: string
          links: Json | null
          mode: string
          new_primo: number | null
          prev_primo: number | null
          started_at: string
          status: string
          undone_at: string | null
          updated: number
        }
        ComputedFields: never
        Insert: {
          added?: number
          applied_at?: string | null
          comparison?: Json | null
          deleted?: number
          error?: string | null
          fetched?: number
          finished_at?: string | null
          id?: string
          links?: Json | null
          mode: string
          new_primo?: number | null
          prev_primo?: number | null
          started_at?: string
          status?: string
          undone_at?: string | null
          updated?: number
        }
        Update: {
          added?: number
          applied_at?: string | null
          comparison?: Json | null
          deleted?: number
          error?: string | null
          fetched?: number
          finished_at?: string | null
          id?: string
          links?: Json | null
          mode?: string
          new_primo?: number | null
          prev_primo?: number | null
          started_at?: string
          status?: string
          undone_at?: string | null
          updated?: number
        }
        Relationships: []
      }
      future_expenses: {
        Row: {
          belob: number
          bilag: string | null
          created_at: string
          dato: string | null
          faktura: string | null
          id: string
          konto: number
          matched: boolean
          matched_txn_id: number | null
          modkonto: number | null
          moms: string | null
          tekst: string | null
        }
        ComputedFields: never
        Insert: {
          belob?: number
          bilag?: string | null
          created_at?: string
          dato?: string | null
          faktura?: string | null
          id?: string
          konto: number
          matched?: boolean
          matched_txn_id?: number | null
          modkonto?: number | null
          moms?: string | null
          tekst?: string | null
        }
        Update: {
          belob?: number
          bilag?: string | null
          created_at?: string
          dato?: string | null
          faktura?: string | null
          id?: string
          konto?: number
          matched?: boolean
          matched_txn_id?: number | null
          modkonto?: number | null
          moms?: string | null
          tekst?: string | null
        }
        Relationships: []
      }
      future_expenses_backup: {
        Row: {
          id: string
          matched: boolean
          matched_txn_id: number | null
          run_id: string | null
        }
        ComputedFields: never
        Insert: {
          id: string
          matched: boolean
          matched_txn_id?: number | null
          run_id?: string | null
        }
        Update: {
          id?: string
          matched?: boolean
          matched_txn_id?: number | null
          run_id?: string | null
        }
        Relationships: []
      }
      moms_betalt: {
        Row: {
          amount: number
          quarter: number
          year: number
        }
        ComputedFields: never
        Insert: {
          amount?: number
          quarter: number
          year?: number
        }
        Update: {
          amount?: number
          quarter?: number
          year?: number
        }
        Relationships: []
      }
      pipeline_jobs: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          description: string
          expected_payment_date: string
          id: string
          konto: number
          notes: string | null
          probability: number
          status: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          customer_id: string
          description: string
          expected_payment_date: string
          id?: string
          konto?: number
          notes?: string | null
          probability?: number
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          description?: string
          expected_payment_date?: string
          id?: string
          konto?: number
          notes?: string | null
          probability?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_jobs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          approved: boolean
          created_at: string
          email: string | null
          id: string
          magic_link: string | null
          magic_token: string | null
          name: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          email?: string | null
          id: string
          magic_link?: string | null
          magic_token?: string | null
          name?: string
        }
        Update: {
          approved?: boolean
          created_at?: string
          email?: string | null
          id?: string
          magic_link?: string | null
          magic_token?: string | null
          name?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          key: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          value?: NonNullable<Json>
        }
        Update: {
          key?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      todo_cards: {
        Row: {
          assigned_to: string | null
          column_id: string
          created_at: string
          description: string | null
          id: string
          sort_order: number
          title: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          column_id: string
          created_at?: string
          description?: string | null
          id?: string
          sort_order?: number
          title: string
        }
        Update: {
          assigned_to?: string | null
          column_id?: string
          created_at?: string
          description?: string | null
          id?: string
          sort_order?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "todo_cards_column_id_fkey"
            columns: ["column_id"]
            isOneToOne: false
            referencedRelation: "todo_columns"
            referencedColumns: ["id"]
          },
        ]
      }
      todo_columns: {
        Row: {
          created_at: string
          id: string
          sort_order: number
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          sort_order?: number
          title: string
        }
        Update: {
          created_at?: string
          id?: string
          sort_order?: number
          title?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          belob: number
          bilag: string | null
          customer_id: string | null
          dato: string | null
          economic_entry_id: number | null
          faktura: string | null
          id: number
          konto: number
          modkonto: number | null
          moms: string | null
          source: string
          synced_at: string | null
          tekst: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          belob?: number
          bilag?: string | null
          customer_id?: string | null
          dato?: string | null
          economic_entry_id?: number | null
          faktura?: string | null
          id?: number
          konto: number
          modkonto?: number | null
          moms?: string | null
          source?: string
          synced_at?: string | null
          tekst?: string | null
          type?: string | null
        }
        Update: {
          belob?: number
          bilag?: string | null
          customer_id?: string | null
          dato?: string | null
          economic_entry_id?: number | null
          faktura?: string | null
          id?: number
          konto?: number
          modkonto?: number | null
          moms?: string | null
          source?: string
          synced_at?: string | null
          tekst?: string | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions_backup_excel: {
        Row: {
          backed_up_at: string
          belob: number
          bilag: string | null
          customer_id: string | null
          dato: string | null
          faktura: string | null
          id: number
          konto: number
          modkonto: number | null
          moms: string | null
          run_id: string | null
          tekst: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string
          belob?: number
          bilag?: string | null
          customer_id?: string | null
          dato?: string | null
          faktura?: string | null
          id: number
          konto: number
          modkonto?: number | null
          moms?: string | null
          run_id?: string | null
          tekst?: string | null
          type?: string | null
        }
        Update: {
          backed_up_at?: string
          belob?: number
          bilag?: string | null
          customer_id?: string | null
          dato?: string | null
          faktura?: string | null
          id?: number
          konto?: number
          modkonto?: number | null
          moms?: string | null
          run_id?: string | null
          tekst?: string | null
          type?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      profiles_directory: {
        Row: {
          approved: boolean | null
          id: string | null
          name: string | null
        }
        ComputedFields: never
        Insert: {
          approved?: boolean | null
          id?: string | null
          name?: string | null
        }
        Update: {
          approved?: boolean | null
          id?: string | null
          name?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_list_profiles: {
        Args: Record<PropertyKey, never>
        Returns: {
          approved: boolean
          created_at: string
          email: string
          id: string
          magic_link: string
          magic_token: string
          name: string
        }[]
      }
      budget_lifecycle: {
        Args: { _action: string; _context?: Json; _id: string }
        Returns: string
      }
      budget_replace_entries: {
        Args: { _entries: Json; _id: string }
        Returns: undefined
      }
      budget_rules_snapshot: {
        Args: { _budget: string; _year: number }
        Returns: Json
      }
      budget_set_approvers: { Args: { _users: string[] }; Returns: undefined }
      budget_start_sandbox: {
        Args: { _year: number }
        Returns: {
          approvals: NonNullable<Json>
          created_at: string
          financial_context: NonNullable<Json>
          frozen: boolean
          id: string
          is_active: boolean
          is_reference: boolean
          name: string
          parent_id: string | null
          rule_snapshot: NonNullable<Json>
          scenario: string
          selected_for_approval: boolean
          settings: NonNullable<Json>
          status: string
          updated_at: string
          version: number
          year: number
        }[]
        SetofOptions: {
          from: "*"
          to: "budgets"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      budget_transfer_tax: { Args: { _id: string }; Returns: undefined }
      economic_apply_replace: { Args: { _run: string }; Returns: Json }
      economic_compare: { Args: { _run: string }; Returns: Json }
      economic_link_map: {
        Args: { _run: string }
        Returns: {
          entry_id: number
          method: string
          old_id: number
        }[]
      }
      economic_links_report: { Args: { _run: string }; Returns: Json }
      economic_undo: { Args: Record<PropertyKey, never>; Returns: Json }
      economic_upsert_from_staging: {
        Args: { _run: string; _years_from: string }
        Returns: Json
      }
      get_profile_full: {
        Args: { _user_id: string }
        Returns: {
          approved: boolean
          created_at: string
          email: string
          id: string
          magic_link: string
          magic_token: string
          name: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_approved: { Args: { _user_id: string }; Returns: boolean }
      is_channel_member: {
        Args: { _channel_id: string; _user_id: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user"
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
      app_role: ["admin", "user"],
    },
  },
} as const
