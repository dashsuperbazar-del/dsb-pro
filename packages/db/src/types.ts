export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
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
  public: {
    Tables: {
      account_openings: {
        Row: {
          account_kind: string
          amount_paise: number
          as_of_date: string
          client_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          deleted_at: number | null
          id: string
          party_id: string | null
          reason: string
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          void_reason: string | null
          voided_at: string | null
        }
        Insert: {
          account_kind: string
          amount_paise: number
          as_of_date: string
          client_id: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          deleted_at?: number | null
          id?: string
          party_id?: string | null
          reason: string
          shop_id: string
          status?: string
          tenant_id: string
          updated_at?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          account_kind?: string
          amount_paise?: number
          as_of_date?: string
          client_id?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          deleted_at?: number | null
          id?: string
          party_id?: string | null
          reason?: string
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_openings_tenant_id_customer_id_fkey"
            columns: ["tenant_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "account_openings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_openings_tenant_id_party_id_fkey"
            columns: ["tenant_id", "party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "account_openings_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      ai_calls: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: number | null
          fn: string
          id: string
          key_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          fn: string
          id?: string
          key_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          fn?: string
          id?: string
          key_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_calls_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "ai_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_calls_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_hints: {
        Row: {
          ai_key_id: string
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          id: string
          means: string
          shop_id: string
          supplier_text: string
          tenant_id: string
          updated_at: number
          written: string
        }
        Insert: {
          ai_key_id: string
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          means: string
          shop_id: string
          supplier_text?: string
          tenant_id: string
          updated_at?: number
          written: string
        }
        Update: {
          ai_key_id?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          means?: string
          shop_id?: string
          supplier_text?: string
          tenant_id?: string
          updated_at?: number
          written?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_hints_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_hints_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_keys: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          expires_at: string
          id: string
          key_hash: string
          last_used_at: string | null
          revoked_at: string | null
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          expires_at: string
          id?: string
          key_hash: string
          last_used_at?: string | null
          revoked_at?: string | null
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          expires_at?: string
          id?: string
          key_hash?: string
          last_used_at?: string | null
          revoked_at?: string | null
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_keys_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_keys_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      app_migration_receipts: {
        Row: {
          applied_at: string
          applied_by: string
          checksum_sha256: string
          version: string
        }
        Insert: {
          applied_at?: string
          applied_by?: string
          checksum_sha256: string
          version: string
        }
        Update: {
          applied_at?: string
          applied_by?: string
          checksum_sha256?: string
          version?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          after: Json | null
          before: Json | null
          created_at: string
          device_id: string | null
          id: string
          row_id: string
          table_name: string
          tenant_id: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          after?: Json | null
          before?: Json | null
          created_at?: string
          device_id?: string | null
          id?: string
          row_id: string
          table_name: string
          tenant_id?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          after?: Json | null
          before?: Json | null
          created_at?: string
          device_id?: string | null
          id?: string
          row_id?: string
          table_name?: string
          tenant_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      backup_runs: {
        Row: {
          app_version: string | null
          created_at: string
          destinations: Json
          dump_size_bytes: number | null
          error: string | null
          finished_at: string | null
          id: string
          manifest: Json | null
          schema_version: number | null
          sha256: string | null
          started_at: string
          status: string
        }
        Insert: {
          app_version?: string | null
          created_at?: string
          destinations?: Json
          dump_size_bytes?: number | null
          error?: string | null
          finished_at?: string | null
          id?: string
          manifest?: Json | null
          schema_version?: number | null
          sha256?: string | null
          started_at: string
          status?: string
        }
        Update: {
          app_version?: string | null
          created_at?: string
          destinations?: Json
          dump_size_bytes?: number | null
          error?: string | null
          finished_at?: string | null
          id?: string
          manifest?: Json | null
          schema_version?: number | null
          sha256?: string | null
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      bill_readers: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: number | null
          id: string
          last_problem: string | null
          last_started_at: string | null
          next_start_at: string | null
          routine_id: string
          secret_id: string
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          last_problem?: string | null
          last_started_at?: string | null
          next_start_at?: string | null
          routine_id: string
          secret_id: string
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          last_problem?: string | null
          last_started_at?: string | null
          next_start_at?: string | null
          routine_id?: string
          secret_id?: string
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "bill_readers_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bill_readers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      carton_counts: {
        Row: {
          client_id: string
          counted_at: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          item_id: string
          shop_id: string
          sizes: Json
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          counted_at?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id: string
          shop_id: string
          sizes: Json
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          counted_at?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id?: string
          shop_id?: string
          sizes?: Json
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "carton_counts_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carton_counts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carton_counts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      carton_prices: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          item_id: string
          kind: string
          pack: number
          price_paise: number
          set_at: string
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id: string
          kind: string
          pack: number
          price_paise: number
          set_at?: string
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id?: string
          kind?: string
          pack?: number
          price_paise?: number
          set_at?: string
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "carton_prices_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carton_prices_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carton_prices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          name: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          name: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          name?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "categories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      crash_reports: {
        Row: {
          app_version: string
          client_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: number | null
          happened_at: string
          id: string
          kind: string
          page: string
          phone: string
          place: string
          tenant_id: string
          times: number
          updated_at: number
          what: string
        }
        Insert: {
          app_version?: string
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          happened_at: string
          id: string
          kind: string
          page?: string
          phone?: string
          place?: string
          tenant_id: string
          times?: number
          updated_at?: number
          what?: string
        }
        Update: {
          app_version?: string
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          happened_at?: string
          id?: string
          kind?: string
          page?: string
          phone?: string
          place?: string
          tenant_id?: string
          times?: number
          updated_at?: number
          what?: string
        }
        Relationships: [
          {
            foreignKeyName: "crash_reports_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          client_id: string | null
          created_at: string
          created_by: string
          credit_limit_paise: number
          deleted_at: number | null
          erased_at: string | null
          gstin: string | null
          id: string
          name: string
          normalized_name: string | null
          notes: string | null
          phone: string | null
          sale_credit_limit_paise: number | null
          tenant_id: string
          updated_at: number
        }
        Insert: {
          address?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          credit_limit_paise?: number
          deleted_at?: number | null
          erased_at?: string | null
          gstin?: string | null
          id?: string
          name: string
          normalized_name?: string | null
          notes?: string | null
          phone?: string | null
          sale_credit_limit_paise?: number | null
          tenant_id: string
          updated_at?: number
        }
        Update: {
          address?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          credit_limit_paise?: number
          deleted_at?: number | null
          erased_at?: string | null
          gstin?: string | null
          id?: string
          name?: string
          normalized_name?: string | null
          notes?: string | null
          phone?: string | null
          sale_credit_limit_paise?: number | null
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "customers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      devices: {
        Row: {
          app_version: string | null
          client_id: string | null
          created_at: string
          created_by: string
          device_id: string
          id: string
          label: string | null
          last_seen: string
          last_sync_at: string | null
          revoked_at: string | null
          schema_version: number
          sync_cursors: Json
          tenant_id: string
          updated_at: number
          user_id: string
        }
        Insert: {
          app_version?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          device_id: string
          id?: string
          label?: string | null
          last_seen?: string
          last_sync_at?: string | null
          revoked_at?: string | null
          schema_version?: number
          sync_cursors?: Json
          tenant_id: string
          updated_at?: number
          user_id: string
        }
        Update: {
          app_version?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          device_id?: string
          id?: string
          label?: string | null
          last_seen?: string
          last_sync_at?: string | null
          revoked_at?: string | null
          schema_version?: number
          sync_cursors?: Json
          tenant_id?: string
          updated_at?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "devices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_sequences: {
        Row: {
          id: string
          next_no: number
          series: string
          shop_id: string
          tenant_id: string
        }
        Insert: {
          id?: string
          next_no?: number
          series: string
          shop_id: string
          tenant_id: string
        }
        Update: {
          id?: string
          next_no?: number
          series?: string
          shop_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "doc_sequences_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_sequences_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      document_remark_events: {
        Row: {
          action: string
          actor: string | null
          body: string
          client_id: string
          created_at: string
          deleted_at: number | null
          doc_kind: string
          id: string
          remark_id: string
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          version: number
        }
        Insert: {
          action: string
          actor?: string | null
          body: string
          client_id?: string
          created_at?: string
          deleted_at?: number | null
          doc_kind: string
          id?: string
          remark_id: string
          shop_id: string
          status: string
          tenant_id: string
          updated_at?: number
          version: number
        }
        Update: {
          action?: string
          actor?: string | null
          body?: string
          client_id?: string
          created_at?: string
          deleted_at?: number | null
          doc_kind?: string
          id?: string
          remark_id?: string
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_remark_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_remark_events_tenant_id_remark_id_fkey"
            columns: ["tenant_id", "remark_id"]
            isOneToOne: false
            referencedRelation: "document_remarks"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "document_remark_events_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      document_remarks: {
        Row: {
          body: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          doc_kind: string
          id: string
          purchase_bill_id: string | null
          sale_invoice_id: string | null
          settled_at: string | null
          settled_by: string | null
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          version: number
        }
        Insert: {
          body: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_kind: string
          id?: string
          purchase_bill_id?: string | null
          sale_invoice_id?: string | null
          settled_at?: string | null
          settled_by?: string | null
          shop_id: string
          status?: string
          tenant_id: string
          updated_at?: number
          version?: number
        }
        Update: {
          body?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_kind?: string
          id?: string
          purchase_bill_id?: string | null
          sale_invoice_id?: string | null
          settled_at?: string | null
          settled_by?: string | null
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_remarks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_remarks_tenant_id_purchase_bill_id_fkey"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["tenant_id", "purchase_bill_id"]
          },
          {
            foreignKeyName: "document_remarks_tenant_id_purchase_bill_id_fkey"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "document_remarks_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["tenant_id", "sale_invoice_id"]
          },
          {
            foreignKeyName: "document_remarks_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "document_remarks_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount_paise: number
          business_date: string
          category: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          description: string
          id: string
          mode: string
          reference: string | null
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          amount_paise: number
          business_date: string
          category: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          description: string
          id?: string
          mode: string
          reference?: string | null
          shop_id: string
          status?: string
          tenant_id: string
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          amount_paise?: number
          business_date?: string
          category?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          description?: string
          id?: string
          mode?: string
          reference?: string | null
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      financial_requests: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          operation: string
          request: Json
          request_version: number
          result: Json
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          operation: string
          request: Json
          request_version?: number
          result: Json
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          operation?: string
          request?: Json
          request_version?: number
          result?: Json
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "financial_requests_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_requests_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      group_counts: {
        Row: {
          client_id: string
          counted_at: string
          counted_qty: number
          created_at: string
          created_by: string
          deleted_at: number | null
          group_item_id: string | null
          id: string
          item_id: string
          purchase_bill_id: string | null
          shop_id: string
          stock_count_id: string | null
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          counted_at: string
          counted_qty: number
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          group_item_id?: string | null
          id?: string
          item_id: string
          purchase_bill_id?: string | null
          shop_id: string
          stock_count_id?: string | null
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          counted_at?: string
          counted_qty?: number
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          group_item_id?: string | null
          id?: string
          item_id?: string
          purchase_bill_id?: string | null
          shop_id?: string
          stock_count_id?: string | null
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_counts_group_item_id_fkey"
            columns: ["group_item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_counts_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_counts_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["purchase_bill_id"]
          },
          {
            foreignKeyName: "group_counts_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_counts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_counts_stock_count_id_fkey"
            columns: ["stock_count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_counts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      gstr1_filings: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          filed_by: string
          fingerprint: string
          id: string
          line_count: number
          period: string
          shop_id: string
          tax_paise: number
          taxable_paise: number
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          filed_by?: string
          fingerprint: string
          id?: string
          line_count: number
          period: string
          shop_id: string
          tax_paise: number
          taxable_paise: number
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          filed_by?: string
          fingerprint?: string
          id?: string
          line_count?: number
          period?: string
          shop_id?: string
          tax_paise?: number
          taxable_paise?: number
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "gstr1_filings_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gstr1_filings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          accepted_at: string | null
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          expires_at: string
          id: string
          revoked_at: string | null
          role: string
          shop_ids: string[]
          tenant_id: string
          token: string
          updated_at: number
        }
        Insert: {
          accepted_at?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          expires_at: string
          id?: string
          revoked_at?: string | null
          role: string
          shop_ids?: string[]
          tenant_id: string
          token: string
          updated_at?: number
        }
        Update: {
          accepted_at?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          expires_at?: string
          id?: string
          revoked_at?: string | null
          role?: string
          shop_ids?: string[]
          tenant_id?: string
          token?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "invites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      item_aliases: {
        Row: {
          alias: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          item_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          alias: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          alias?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_aliases_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_aliases_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      item_barcodes: {
        Row: {
          barcode: string
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          item_id: string
          tenant_id: string
          unit_level: number
          updated_at: number
        }
        Insert: {
          barcode: string
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id: string
          tenant_id: string
          unit_level: number
          updated_at?: number
        }
        Update: {
          barcode?: string
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id?: string
          tenant_id?: string
          unit_level?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_barcodes_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_barcodes_item_same_tenant_fk"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "item_barcodes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      item_expiry_marks: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          expiry_date: string
          id: string
          item_id: string
          purchase_bill_item_id: string
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          expiry_date: string
          id?: string
          item_id: string
          purchase_bill_item_id: string
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          expiry_date?: string
          id?: string
          item_id?: string
          purchase_bill_item_id?: string
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_expiry_marks_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_expiry_marks_purchase_bill_item_id_fkey"
            columns: ["purchase_bill_item_id"]
            isOneToOne: true
            referencedRelation: "purchase_bill_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_expiry_marks_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_expiry_marks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      item_prices: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          effective_from: string
          effective_to: string | null
          id: string
          item_id: string
          kind: string
          price_paise: number
          shop_id: string | null
          tenant_id: string
          unit_level: number
          updated_at: number
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          effective_from?: string
          effective_to?: string | null
          id?: string
          item_id: string
          kind: string
          price_paise: number
          shop_id?: string | null
          tenant_id: string
          unit_level: number
          updated_at?: number
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          effective_from?: string
          effective_to?: string | null
          id?: string
          item_id?: string
          kind?: string
          price_paise?: number
          shop_id?: string | null
          tenant_id?: string
          unit_level?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_prices_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_prices_item_same_tenant_fk"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "item_prices_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_prices_shop_same_tenant_fk"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "item_prices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          category_id: string | null
          client_id: string | null
          conv1: number | null
          conv2: number | null
          created_at: string
          created_by: string
          deleted_at: number | null
          group_id: string | null
          group_since: string | null
          hsn: string | null
          id: string
          image_path: string | null
          is_active: boolean
          is_group: boolean
          left_group_id: string | null
          min_stock: number
          name: string
          sku: string | null
          tax_rate_bp: number
          tenant_id: string
          unit1: string
          unit2: string | null
          unit3: string | null
          updated_at: number
        }
        Insert: {
          category_id?: string | null
          client_id?: string | null
          conv1?: number | null
          conv2?: number | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          group_id?: string | null
          group_since?: string | null
          hsn?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          is_group?: boolean
          left_group_id?: string | null
          min_stock?: number
          name: string
          sku?: string | null
          tax_rate_bp?: number
          tenant_id: string
          unit1: string
          unit2?: string | null
          unit3?: string | null
          updated_at?: number
        }
        Update: {
          category_id?: string | null
          client_id?: string | null
          conv1?: number | null
          conv2?: number | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          group_id?: string | null
          group_since?: string | null
          hsn?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          is_group?: boolean
          left_group_id?: string | null
          min_stock?: number
          name?: string
          sku?: string | null
          tax_rate_bp?: number
          tenant_id?: string
          unit1?: string
          unit2?: string | null
          unit3?: string | null
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_category_same_tenant_fk"
            columns: ["tenant_id", "category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "items_group_same_tenant_fk"
            columns: ["tenant_id", "group_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "items_left_group_same_tenant_fk"
            columns: ["tenant_id", "left_group_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      legacy_import_runs: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          shop_id: string
          source_exported_at: string
          source_version: number
          summary: Json
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          shop_id: string
          source_exported_at: string
          source_version: number
          summary: Json
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          shop_id?: string
          source_exported_at?: string
          source_version?: number
          summary?: Json
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "legacy_import_runs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "legacy_import_runs_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      opening_settlements: {
        Row: {
          account_kind: string
          amount_paise: number
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          effective_date: string
          id: string
          opening_id: string
          payment_id: string
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          void_reason: string | null
          voided_at: string | null
        }
        Insert: {
          account_kind: string
          amount_paise: number
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          effective_date: string
          id?: string
          opening_id: string
          payment_id: string
          shop_id: string
          status?: string
          tenant_id: string
          updated_at?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          account_kind?: string
          amount_paise?: number
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          effective_date?: string
          id?: string
          opening_id?: string
          payment_id?: string
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "opening_settlements_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opening_settlements_tenant_id_opening_id_fkey"
            columns: ["tenant_id", "opening_id"]
            isOneToOne: false
            referencedRelation: "account_openings"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "opening_settlements_tenant_id_payment_id_fkey"
            columns: ["tenant_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "opening_settlements_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      order_events: {
        Row: {
          actor: string | null
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          from_status: string | null
          id: string
          order_id: string
          reason: string | null
          tenant_id: string
          to_status: string
          updated_at: number
        }
        Insert: {
          actor?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          from_status?: string | null
          id?: string
          order_id: string
          reason?: string | null
          tenant_id: string
          to_status: string
          updated_at?: number
        }
        Update: {
          actor?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          from_status?: string | null
          id?: string
          order_id?: string
          reason?: string | null
          tenant_id?: string
          to_status?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_events_tenant_id_order_id_fkey"
            columns: ["tenant_id", "order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      order_items: {
        Row: {
          base_qty: number
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          id: string
          item_id: string
          item_name: string
          line_no: number
          line_total_paise: number
          order_id: string
          qty: number
          tenant_id: string
          unit_level: number
          unit_name: string
          unit_price_paise: number
          updated_at: number
        }
        Insert: {
          base_qty: number
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          item_id: string
          item_name: string
          line_no: number
          line_total_paise: number
          order_id: string
          qty: number
          tenant_id: string
          unit_level: number
          unit_name: string
          unit_price_paise: number
          updated_at?: number
        }
        Update: {
          base_qty?: number
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          item_id?: string
          item_name?: string
          line_no?: number
          line_total_paise?: number
          order_id?: string
          qty?: number
          tenant_id?: string
          unit_level?: number
          unit_name?: string
          unit_price_paise?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "order_items_tenant_id_order_id_fkey"
            columns: ["tenant_id", "order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      orders: {
        Row: {
          caller_digest: string
          cancel_reason: string | null
          client_id: string
          contact_address: string | null
          contact_name: string
          contact_phone: string
          created_at: string
          created_by: string | null
          customer_note: string | null
          deleted_at: number | null
          delivery_fee_paise: number
          delivery_slot: string | null
          fulfilment: string
          id: string
          public_ref: string
          request_id: string
          reservation_expires_at: string
          revision: number
          sale_invoice_id: string | null
          shop_id: string
          status: string
          subtotal_paise: number
          tenant_id: string
          token_digest: string
          total_paise: number
          updated_at: number
        }
        Insert: {
          caller_digest: string
          cancel_reason?: string | null
          client_id: string
          contact_address?: string | null
          contact_name: string
          contact_phone: string
          created_at?: string
          created_by?: string | null
          customer_note?: string | null
          deleted_at?: number | null
          delivery_fee_paise?: number
          delivery_slot?: string | null
          fulfilment: string
          id?: string
          public_ref: string
          request_id: string
          reservation_expires_at: string
          revision?: number
          sale_invoice_id?: string | null
          shop_id: string
          status?: string
          subtotal_paise: number
          tenant_id: string
          token_digest: string
          total_paise: number
          updated_at?: number
        }
        Update: {
          caller_digest?: string
          cancel_reason?: string | null
          client_id?: string
          contact_address?: string | null
          contact_name?: string
          contact_phone?: string
          created_at?: string
          created_by?: string | null
          customer_note?: string | null
          deleted_at?: number | null
          delivery_fee_paise?: number
          delivery_slot?: string | null
          fulfilment?: string
          id?: string
          public_ref?: string
          request_id?: string
          reservation_expires_at?: string
          revision?: number
          sale_invoice_id?: string | null
          shop_id?: string
          status?: string
          subtotal_paise?: number
          tenant_id?: string
          token_digest?: string
          total_paise?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      parties: {
        Row: {
          address: string | null
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          gstin: string | null
          id: string
          name: string
          phone: string | null
          tenant_id: string
          updated_at: number
        }
        Insert: {
          address?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          gstin?: string | null
          id?: string
          name: string
          phone?: string | null
          tenant_id: string
          updated_at?: number
        }
        Update: {
          address?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          gstin?: string | null
          id?: string
          name?: string
          phone?: string | null
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "parties_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      party_merges: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          moved: Json
          source_name: string
          source_party_id: string
          target_name: string
          target_party_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          moved: Json
          source_name: string
          source_party_id: string
          target_name: string
          target_party_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          moved?: Json
          source_name?: string
          source_party_id?: string
          target_name?: string
          target_party_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "party_merges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "party_merges_tenant_id_source_party_id_fkey"
            columns: ["tenant_id", "source_party_id"]
            isOneToOne: true
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "party_merges_tenant_id_target_party_id_fkey"
            columns: ["tenant_id", "target_party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      payment_allocations: {
        Row: {
          amount_paise: number
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          doc_id: string | null
          doc_type: string
          effective_date: string
          effective_date_source: string
          id: string
          payment_id: string
          purchase_bill_id: string | null
          sale_invoice_id: string | null
          status: string
          tenant_id: string
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          amount_paise: number
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_id?: string | null
          doc_type: string
          effective_date: string
          effective_date_source: string
          id?: string
          payment_id: string
          purchase_bill_id?: string | null
          sale_invoice_id?: string | null
          status?: string
          tenant_id: string
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          amount_paise?: number
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_id?: string | null
          doc_type?: string
          effective_date?: string
          effective_date_source?: string
          id?: string
          payment_id?: string
          purchase_bill_id?: string | null
          sale_invoice_id?: string | null
          status?: string
          tenant_id?: string
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_allocations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_tenant_id_payment_id_fkey"
            columns: ["tenant_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_tenant_id_purchase_bill_id_fkey"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["tenant_id", "purchase_bill_id"]
          },
          {
            foreignKeyName: "payment_allocations_tenant_id_purchase_bill_id_fkey"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["tenant_id", "sale_invoice_id"]
          },
          {
            foreignKeyName: "payment_allocations_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_paise: number
          business_date: string
          client_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          deleted_at: number | null
          direction: string
          id: string
          kind: string
          mode: string
          party_id: string | null
          reference: string | null
          shop_id: string
          source_sale_invoice_id: string | null
          source_sale_return_id: string | null
          status: string
          tenant_id: string
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          amount_paise: number
          business_date: string
          client_id: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          deleted_at?: number | null
          direction?: string
          id?: string
          kind: string
          mode: string
          party_id?: string | null
          reference?: string | null
          shop_id: string
          source_sale_invoice_id?: string | null
          source_sale_return_id?: string | null
          status?: string
          tenant_id: string
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          amount_paise?: number
          business_date?: string
          client_id?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          deleted_at?: number | null
          direction?: string
          id?: string
          kind?: string
          mode?: string
          party_id?: string | null
          reference?: string | null
          shop_id?: string
          source_sale_invoice_id?: string | null
          source_sale_return_id?: string | null
          status?: string
          tenant_id?: string
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_source_sale_return_fk"
            columns: ["tenant_id", "source_sale_return_id"]
            isOneToOne: false
            referencedRelation: "sale_returns"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "payments_tenant_id_customer_id_fkey"
            columns: ["tenant_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_tenant_id_party_id_fkey"
            columns: ["tenant_id", "party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "payments_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "payments_tenant_id_source_sale_invoice_id_fkey"
            columns: ["tenant_id", "source_sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["tenant_id", "sale_invoice_id"]
          },
          {
            foreignKeyName: "payments_tenant_id_source_sale_invoice_id_fkey"
            columns: ["tenant_id", "source_sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      permissions: {
        Row: {
          code: string
          description: string
        }
        Insert: {
          code: string
          description: string
        }
        Update: {
          code?: string
          description?: string
        }
        Relationships: []
      }
      purchase_bill_charges: {
        Row: {
          amount_paise: number
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          label: string
          line_no: number
          purchase_bill_id: string
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          amount_paise: number
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          label: string
          line_no: number
          purchase_bill_id: string
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          amount_paise?: number
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          label?: string
          line_no?: number
          purchase_bill_id?: string
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_bill_charges_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_bill_charges_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_charges_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_charges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_bill_images: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          purchase_bill_id: string
          shop_id: string
          sort_order: number
          storage_path: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          purchase_bill_id: string
          shop_id: string
          sort_order: number
          storage_path: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          purchase_bill_id?: string
          shop_id?: string
          sort_order?: number
          storage_path?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_bill_images_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_bill_images_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_images_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_images_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_bill_items: {
        Row: {
          base_qty: number
          client_id: string
          conv1_snapshot: number | null
          conv2_snapshot: number | null
          created_at: string
          created_by: string
          deleted_at: number | null
          discount_bp: number
          gst_bp: number | null
          hsn_snapshot: string | null
          id: string
          item_id: string
          item_name_snapshot: string
          line_no: number
          line_total_paise: number
          purchase_bill_id: string
          qty: number
          shop_id: string
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          unit_price_paise: number
          updated_at: number
        }
        Insert: {
          base_qty: number
          client_id: string
          conv1_snapshot?: number | null
          conv2_snapshot?: number | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          discount_bp?: number
          gst_bp?: number | null
          hsn_snapshot?: string | null
          id?: string
          item_id: string
          item_name_snapshot: string
          line_no: number
          line_total_paise: number
          purchase_bill_id: string
          qty: number
          shop_id: string
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          unit_price_paise: number
          updated_at?: number
        }
        Update: {
          base_qty?: number
          client_id?: string
          conv1_snapshot?: number | null
          conv2_snapshot?: number | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          discount_bp?: number
          gst_bp?: number | null
          hsn_snapshot?: string | null
          id?: string
          item_id?: string
          item_name_snapshot?: string
          line_no?: number
          line_total_paise?: number
          purchase_bill_id?: string
          qty?: number
          shop_id?: string
          tax_rate_bp_snapshot?: number
          tenant_id?: string
          unit_level?: number
          unit_name_snapshot?: string
          unit_price_paise?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_bill_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_items_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_bill_items_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_items_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bill_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_bill_same_tenant_fk"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["tenant_id", "purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_items_bill_same_tenant_fk"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_items_item_same_tenant_fk"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_items_shop_same_tenant_fk"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      purchase_bills: {
        Row: {
          bill_code: string
          bill_image_path: string | null
          bill_no: string | null
          business_date: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          discount_paise: number
          edited_from_id: string | null
          extra_charges_paise: number
          id: string
          notes: string | null
          party_id: string | null
          payment_type: string
          replaced_by_id: string | null
          round_off_paise: number
          shop_id: string
          status: string
          subtotal_paise: number
          tenant_id: string
          total_paise: number
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          bill_code: string
          bill_image_path?: string | null
          bill_no?: string | null
          business_date: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          discount_paise?: number
          edited_from_id?: string | null
          extra_charges_paise?: number
          id?: string
          notes?: string | null
          party_id?: string | null
          payment_type?: string
          replaced_by_id?: string | null
          round_off_paise?: number
          shop_id: string
          status?: string
          subtotal_paise: number
          tenant_id: string
          total_paise: number
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          bill_code?: string
          bill_image_path?: string | null
          bill_no?: string | null
          business_date?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          discount_paise?: number
          edited_from_id?: string | null
          extra_charges_paise?: number
          id?: string
          notes?: string | null
          party_id?: string | null
          payment_type?: string
          replaced_by_id?: string | null
          round_off_paise?: number
          shop_id?: string
          status?: string
          subtotal_paise?: number
          tenant_id?: string
          total_paise?: number
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_bills_edited_from_fk"
            columns: ["tenant_id", "edited_from_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["tenant_id", "purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_bills_edited_from_fk"
            columns: ["tenant_id", "edited_from_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_bills_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_party_same_tenant_fk"
            columns: ["tenant_id", "party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_bills_replaced_by_fk"
            columns: ["tenant_id", "replaced_by_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["tenant_id", "purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_bills_replaced_by_fk"
            columns: ["tenant_id", "replaced_by_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_bills_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_shop_same_tenant_fk"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_bills_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_draft_lines: {
        Row: {
          client_id: string | null
          confidence: number | null
          created_at: string
          created_by: string | null
          deleted_at: number | null
          draft_id: string
          draft_version: number
          flags: string[]
          id: string
          item_id: string | null
          line_no: number
          photo_strip: Json | null
          printed_line_total_paise: number | null
          proposed_item: Json | null
          proposed_item_name: string | null
          qty: number
          received_qty: number | null
          source_text: string | null
          tenant_id: string
          unit_level: number
          unit_price_paise: number
          updated_at: number
        }
        Insert: {
          client_id?: string | null
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          draft_id: string
          draft_version: number
          flags?: string[]
          id?: string
          item_id?: string | null
          line_no: number
          photo_strip?: Json | null
          printed_line_total_paise?: number | null
          proposed_item?: Json | null
          proposed_item_name?: string | null
          qty: number
          received_qty?: number | null
          source_text?: string | null
          tenant_id: string
          unit_level?: number
          unit_price_paise: number
          updated_at?: number
        }
        Update: {
          client_id?: string | null
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          draft_id?: string
          draft_version?: number
          flags?: string[]
          id?: string
          item_id?: string | null
          line_no?: number
          photo_strip?: Json | null
          printed_line_total_paise?: number | null
          proposed_item?: Json | null
          proposed_item_name?: string | null
          qty?: number
          received_qty?: number | null
          source_text?: string | null
          tenant_id?: string
          unit_level?: number
          unit_price_paise?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_draft_lines_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "purchase_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_draft_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_draft_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_draft_photos: {
        Row: {
          bytes: string
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          draft_id: string
          handed_at: string | null
          id: string
          mime: string
          page: number
          sha256: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          bytes: string
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          draft_id: string
          handed_at?: string | null
          id?: string
          mime: string
          page?: number
          sha256: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          bytes?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          draft_id?: string
          handed_at?: string | null
          id?: string
          mime?: string
          page?: number
          sha256?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_draft_photos_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "purchase_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_draft_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_drafts: {
        Row: {
          ai_key_id: string | null
          ai_note: string | null
          bill_date: string | null
          bill_no: string | null
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          id: string
          paid_cash_marked: boolean
          photo_hashes: string[]
          photo_path: string | null
          printed_total_paise: number | null
          proposed_supplier_name: string | null
          purchase_bill_id: string | null
          read_by: string | null
          review: Json | null
          review_note: string | null
          reviewer_id: string | null
          scan_note: string | null
          scan_problem: string | null
          scan_since: string | null
          scan_supplier_id: string | null
          scan_supplier_name: string | null
          shop_id: string
          source: string
          status: string
          supplier_id: string | null
          tenant_id: string
          updated_at: number
          version: number
        }
        Insert: {
          ai_key_id?: string | null
          ai_note?: string | null
          bill_date?: string | null
          bill_no?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          paid_cash_marked?: boolean
          photo_hashes?: string[]
          photo_path?: string | null
          printed_total_paise?: number | null
          proposed_supplier_name?: string | null
          purchase_bill_id?: string | null
          read_by?: string | null
          review?: Json | null
          review_note?: string | null
          reviewer_id?: string | null
          scan_note?: string | null
          scan_problem?: string | null
          scan_since?: string | null
          scan_supplier_id?: string | null
          scan_supplier_name?: string | null
          shop_id: string
          source?: string
          status?: string
          supplier_id?: string | null
          tenant_id: string
          updated_at?: number
          version?: number
        }
        Update: {
          ai_key_id?: string | null
          ai_note?: string | null
          bill_date?: string | null
          bill_no?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          id?: string
          paid_cash_marked?: boolean
          photo_hashes?: string[]
          photo_path?: string | null
          printed_total_paise?: number | null
          proposed_supplier_name?: string | null
          purchase_bill_id?: string | null
          read_by?: string | null
          review?: Json | null
          review_note?: string | null
          reviewer_id?: string | null
          scan_note?: string | null
          scan_problem?: string | null
          scan_since?: string | null
          scan_supplier_id?: string | null
          scan_supplier_name?: string | null
          shop_id?: string
          source?: string
          status?: string
          supplier_id?: string | null
          tenant_id?: string
          updated_at?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_drafts_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_drafts_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_drafts_scan_supplier_id_fkey"
            columns: ["scan_supplier_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_drafts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_drafts_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_return_items: {
        Row: {
          amount_paise: number
          base_qty: number
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          disposition: string
          hsn_snapshot: string | null
          id: string
          item_id: string
          item_name_snapshot: string
          line_no: number
          purchase_bill_item_id: string
          purchase_return_id: string
          qty: number
          shop_id: string
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          updated_at: number
        }
        Insert: {
          amount_paise: number
          base_qty: number
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          disposition: string
          hsn_snapshot?: string | null
          id?: string
          item_id: string
          item_name_snapshot: string
          line_no: number
          purchase_bill_item_id: string
          purchase_return_id: string
          qty: number
          shop_id: string
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          updated_at?: number
        }
        Update: {
          amount_paise?: number
          base_qty?: number
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          disposition?: string
          hsn_snapshot?: string | null
          id?: string
          item_id?: string
          item_name_snapshot?: string
          line_no?: number
          purchase_bill_item_id?: string
          purchase_return_id?: string
          qty?: number
          shop_id?: string
          tax_rate_bp_snapshot?: number
          tenant_id?: string
          unit_level?: number
          unit_name_snapshot?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_return_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_return_items_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_return_items_tenant_id_purchase_bill_item_id_fkey"
            columns: ["tenant_id", "purchase_bill_item_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_return_items_tenant_id_purchase_return_id_fkey"
            columns: ["tenant_id", "purchase_return_id"]
            isOneToOne: false
            referencedRelation: "purchase_returns"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_return_items_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      purchase_returns: {
        Row: {
          business_date: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          doc_no: string
          doc_seq: number
          id: string
          notes: string | null
          party_id: string | null
          posted_at: string | null
          purchase_bill_id: string
          request_fingerprint: string
          round_off_paise: number
          shop_id: string
          status: string
          tenant_id: string
          total_paise: number
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          business_date: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_no: string
          doc_seq: number
          id?: string
          notes?: string | null
          party_id?: string | null
          posted_at?: string | null
          purchase_bill_id: string
          request_fingerprint: string
          round_off_paise?: number
          shop_id: string
          status?: string
          tenant_id: string
          total_paise?: number
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          business_date?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_no?: string
          doc_seq?: number
          id?: string
          notes?: string | null
          party_id?: string | null
          posted_at?: string | null
          purchase_bill_id?: string
          request_fingerprint?: string
          round_off_paise?: number
          shop_id?: string
          status?: string
          tenant_id?: string
          total_paise?: number
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_returns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_tenant_id_party_id_fkey"
            columns: ["tenant_id", "party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_returns_tenant_id_purchase_bill_id_fkey"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bill_outstanding"
            referencedColumns: ["tenant_id", "purchase_bill_id"]
          },
          {
            foreignKeyName: "purchase_returns_tenant_id_purchase_bill_id_fkey"
            columns: ["tenant_id", "purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_returns_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      repacks: {
        Row: {
          bulk_item_id: string
          bulk_qty_base: number
          bulk_unit_cost: number
          business_date: string
          client_id: string
          cost_known: boolean
          cost_total_paise: number
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          note: string | null
          packed_item_id: string
          packed_qty_base: number
          packed_unit_cost: number
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          bulk_item_id: string
          bulk_qty_base: number
          bulk_unit_cost?: number
          business_date: string
          client_id: string
          cost_known: boolean
          cost_total_paise?: number
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          note?: string | null
          packed_item_id: string
          packed_qty_base: number
          packed_unit_cost?: number
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          bulk_item_id?: string
          bulk_qty_base?: number
          bulk_unit_cost?: number
          business_date?: string
          client_id?: string
          cost_known?: boolean
          cost_total_paise?: number
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          note?: string | null
          packed_item_id?: string
          packed_qty_base?: number
          packed_unit_cost?: number
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "repacks_bulk_item_id_fkey"
            columns: ["bulk_item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repacks_packed_item_id_fkey"
            columns: ["packed_item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repacks_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repacks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          code: string
          role: string
        }
        Insert: {
          code: string
          role: string
        }
        Update: {
          code?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
        ]
      }
      sale_buyer_gstin: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          gstin: string
          id: string
          sale_invoice_id: string
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          gstin: string
          id?: string
          sale_invoice_id: string
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          gstin?: string
          id?: string
          sale_invoice_id?: string
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_buyer_gstin_sale_invoice_id_fkey"
            columns: ["sale_invoice_id"]
            isOneToOne: true
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["sale_invoice_id"]
          },
          {
            foreignKeyName: "sale_buyer_gstin_sale_invoice_id_fkey"
            columns: ["sale_invoice_id"]
            isOneToOne: true
            referencedRelation: "sale_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_buyer_gstin_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_buyer_gstin_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_invoice_items: {
        Row: {
          base_qty: number
          client_id: string
          conv1_snapshot: number | null
          conv2_snapshot: number | null
          created_at: string
          created_by: string
          deleted_at: number | null
          discount_paise: number
          entry_mode: string
          hsn_snapshot: string | null
          id: string
          is_big_unit: boolean
          item_id: string | null
          item_name_snapshot: string
          line_kind: string
          line_no: number
          line_total_paise: number
          list_price_snapshot_paise: number | null
          overridden_by: string | null
          price_kind: string
          price_source: string
          qty: number
          sale_invoice_id: string
          shop_id: string
          tax_paise: number
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          unit_price_paise: number
          updated_at: number
        }
        Insert: {
          base_qty: number
          client_id: string
          conv1_snapshot?: number | null
          conv2_snapshot?: number | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          discount_paise?: number
          entry_mode: string
          hsn_snapshot?: string | null
          id?: string
          is_big_unit: boolean
          item_id?: string | null
          item_name_snapshot: string
          line_kind?: string
          line_no: number
          line_total_paise: number
          list_price_snapshot_paise?: number | null
          overridden_by?: string | null
          price_kind: string
          price_source?: string
          qty: number
          sale_invoice_id: string
          shop_id: string
          tax_paise?: number
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          unit_price_paise: number
          updated_at?: number
        }
        Update: {
          base_qty?: number
          client_id?: string
          conv1_snapshot?: number | null
          conv2_snapshot?: number | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          discount_paise?: number
          entry_mode?: string
          hsn_snapshot?: string | null
          id?: string
          is_big_unit?: boolean
          item_id?: string | null
          item_name_snapshot?: string
          line_kind?: string
          line_no?: number
          line_total_paise?: number
          list_price_snapshot_paise?: number | null
          overridden_by?: string | null
          price_kind?: string
          price_source?: string
          qty?: number
          sale_invoice_id?: string
          shop_id?: string
          tax_paise?: number
          tax_rate_bp_snapshot?: number
          tenant_id?: string
          unit_level?: number
          unit_name_snapshot?: string
          unit_price_paise?: number
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_invoice_items_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_invoice_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_invoice_items_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_invoice_items_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["tenant_id", "sale_invoice_id"]
          },
          {
            foreignKeyName: "sale_invoice_items_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_invoice_items_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      sale_invoices: {
        Row: {
          bill_code: string
          business_date: string
          client_id: string
          created_at: string
          created_by: string
          credit_limit_snapshot_paise: number | null
          credit_outstanding_snapshot_paise: number | null
          credit_override_by: string | null
          customer_id: string | null
          deleted_at: number | null
          discount_paise: number
          doc_no: string
          doc_seq: number
          extra_charges_paise: number
          finalized_at: string | null
          id: string
          invoice_type: string
          made_at: string | null
          notes: string | null
          round_off_paise: number
          shop_id: string
          status: string
          subtotal_paise: number
          summary_kind: string | null
          tax_paise: number
          tenant_id: string
          total_paise: number
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          bill_code: string
          business_date: string
          client_id: string
          created_at?: string
          created_by?: string
          credit_limit_snapshot_paise?: number | null
          credit_outstanding_snapshot_paise?: number | null
          credit_override_by?: string | null
          customer_id?: string | null
          deleted_at?: number | null
          discount_paise?: number
          doc_no: string
          doc_seq: number
          extra_charges_paise?: number
          finalized_at?: string | null
          id?: string
          invoice_type?: string
          made_at?: string | null
          notes?: string | null
          round_off_paise?: number
          shop_id: string
          status?: string
          subtotal_paise: number
          summary_kind?: string | null
          tax_paise?: number
          tenant_id: string
          total_paise: number
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          bill_code?: string
          business_date?: string
          client_id?: string
          created_at?: string
          created_by?: string
          credit_limit_snapshot_paise?: number | null
          credit_outstanding_snapshot_paise?: number | null
          credit_override_by?: string | null
          customer_id?: string | null
          deleted_at?: number | null
          discount_paise?: number
          doc_no?: string
          doc_seq?: number
          extra_charges_paise?: number
          finalized_at?: string | null
          id?: string
          invoice_type?: string
          made_at?: string | null
          notes?: string | null
          round_off_paise?: number
          shop_id?: string
          status?: string
          subtotal_paise?: number
          summary_kind?: string | null
          tax_paise?: number
          tenant_id?: string
          total_paise?: number
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_invoices_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_invoices_tenant_id_customer_id_fkey"
            columns: ["tenant_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_invoices_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      sale_price_flags: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          doc_no: string
          id: string
          item_id: string
          item_name: string
          price_kind: string
          reason: string
          sale_invoice_id: string
          sale_invoice_item_id: string
          saved_as_price: boolean
          shop_id: string
          tenant_id: string
          unit_level: number
          unit_name: string | null
          unit_price_paise: number
          updated_at: number
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by: string
          deleted_at?: number | null
          doc_no: string
          id?: string
          item_id: string
          item_name: string
          price_kind: string
          reason: string
          sale_invoice_id: string
          sale_invoice_item_id: string
          saved_as_price?: boolean
          shop_id: string
          tenant_id: string
          unit_level: number
          unit_name?: string | null
          unit_price_paise: number
          updated_at?: number
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          doc_no?: string
          id?: string
          item_id?: string
          item_name?: string
          price_kind?: string
          reason?: string
          sale_invoice_id?: string
          sale_invoice_item_id?: string
          saved_as_price?: boolean
          shop_id?: string
          tenant_id?: string
          unit_level?: number
          unit_name?: string | null
          unit_price_paise?: number
          updated_at?: number
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_price_flags_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_price_flags_sale_invoice_id_fkey"
            columns: ["sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["sale_invoice_id"]
          },
          {
            foreignKeyName: "sale_price_flags_sale_invoice_id_fkey"
            columns: ["sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_price_flags_sale_invoice_item_id_fkey"
            columns: ["sale_invoice_item_id"]
            isOneToOne: false
            referencedRelation: "sale_invoice_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_price_flags_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_price_flags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_return_items: {
        Row: {
          amount_paise: number
          base_qty: number
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          disposition: string
          hsn_snapshot: string | null
          id: string
          item_id: string
          item_name_snapshot: string
          line_no: number
          qty: number
          sale_invoice_item_id: string
          sale_return_id: string
          shop_id: string
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          updated_at: number
        }
        Insert: {
          amount_paise: number
          base_qty: number
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          disposition: string
          hsn_snapshot?: string | null
          id?: string
          item_id: string
          item_name_snapshot: string
          line_no: number
          qty: number
          sale_invoice_item_id: string
          sale_return_id: string
          shop_id: string
          tax_rate_bp_snapshot: number
          tenant_id: string
          unit_level: number
          unit_name_snapshot: string
          updated_at?: number
        }
        Update: {
          amount_paise?: number
          base_qty?: number
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          disposition?: string
          hsn_snapshot?: string | null
          id?: string
          item_id?: string
          item_name_snapshot?: string
          line_no?: number
          qty?: number
          sale_invoice_item_id?: string
          sale_return_id?: string
          shop_id?: string
          tax_rate_bp_snapshot?: number
          tenant_id?: string
          unit_level?: number
          unit_name_snapshot?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_return_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_return_items_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_return_items_tenant_id_sale_invoice_item_id_fkey"
            columns: ["tenant_id", "sale_invoice_item_id"]
            isOneToOne: false
            referencedRelation: "sale_invoice_items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_return_items_tenant_id_sale_return_id_fkey"
            columns: ["tenant_id", "sale_return_id"]
            isOneToOne: false
            referencedRelation: "sale_returns"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_return_items_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      sale_returns: {
        Row: {
          balance_credit_paise: number
          business_date: string
          cash_refund_paise: number
          client_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          deleted_at: number | null
          doc_no: string
          doc_seq: number
          id: string
          notes: string | null
          posted_at: string | null
          request_fingerprint: string
          round_off_paise: number
          sale_invoice_id: string
          shop_id: string
          status: string
          tenant_id: string
          total_paise: number
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          balance_credit_paise?: number
          business_date: string
          cash_refund_paise?: number
          client_id: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          deleted_at?: number | null
          doc_no: string
          doc_seq: number
          id?: string
          notes?: string | null
          posted_at?: string | null
          request_fingerprint: string
          round_off_paise?: number
          sale_invoice_id: string
          shop_id: string
          status?: string
          tenant_id: string
          total_paise?: number
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          balance_credit_paise?: number
          business_date?: string
          cash_refund_paise?: number
          client_id?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          deleted_at?: number | null
          doc_no?: string
          doc_seq?: number
          id?: string
          notes?: string | null
          posted_at?: string | null
          request_fingerprint?: string
          round_off_paise?: number
          sale_invoice_id?: string
          shop_id?: string
          status?: string
          tenant_id?: string
          total_paise?: number
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_returns_tenant_id_customer_id_fkey"
            columns: ["tenant_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_returns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_returns_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["tenant_id", "sale_invoice_id"]
          },
          {
            foreignKeyName: "sale_returns_tenant_id_sale_invoice_id_fkey"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_returns_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      schema_meta: {
        Row: {
          current_version: number
          id: boolean
          min_supported_version: number
          updated_at: string
        }
        Insert: {
          current_version: number
          id?: boolean
          min_supported_version: number
          updated_at?: string
        }
        Update: {
          current_version?: number
          id?: boolean
          min_supported_version?: number
          updated_at?: string
        }
        Relationships: []
      }
      shop_financial_history: {
        Row: {
          allocation_dates_trustworthy_from: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          allocation_dates_trustworthy_from: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          allocation_dates_trustworthy_from?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "shop_financial_history_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_financial_history_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      shops: {
        Row: {
          address: string | null
          allow_negative_stock: boolean
          client_id: string | null
          code: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          fiscal_year_start_month: number
          gstin: string | null
          id: string
          invoice_prefix: string | null
          is_default: boolean
          name: string
          phone: string | null
          printer_width: string
          receipt_footer: string | null
          tenant_id: string
          timezone: string
          updated_at: number
        }
        Insert: {
          address?: string | null
          allow_negative_stock?: boolean
          client_id?: string | null
          code?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          fiscal_year_start_month?: number
          gstin?: string | null
          id?: string
          invoice_prefix?: string | null
          is_default?: boolean
          name: string
          phone?: string | null
          printer_width?: string
          receipt_footer?: string | null
          tenant_id: string
          timezone?: string
          updated_at?: number
        }
        Update: {
          address?: string | null
          allow_negative_stock?: boolean
          client_id?: string | null
          code?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          fiscal_year_start_month?: number
          gstin?: string | null
          id?: string
          invoice_prefix?: string | null
          is_default?: boolean
          name?: string
          phone?: string | null
          printer_width?: string
          receipt_footer?: string | null
          tenant_id?: string
          timezone?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "shops_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_count_lines: {
        Row: {
          amount_estimated: boolean
          amount_paise: number
          client_id: string
          counted_qty: number
          created_at: string
          created_by: string
          damaged_qty: number
          deleted_at: number | null
          expected_qty: number
          from_bill: boolean
          group_item_id: string | null
          id: string
          item_id: string
          reason: string | null
          shop_id: string
          sold_qty: number
          stock_count_id: string
          tenant_id: string
          updated_at: number
          variance_qty: number | null
        }
        Insert: {
          amount_estimated?: boolean
          amount_paise?: number
          client_id: string
          counted_qty: number
          created_at?: string
          created_by?: string
          damaged_qty?: number
          deleted_at?: number | null
          expected_qty: number
          from_bill?: boolean
          group_item_id?: string | null
          id?: string
          item_id: string
          reason?: string | null
          shop_id: string
          sold_qty?: number
          stock_count_id: string
          tenant_id: string
          updated_at?: number
          variance_qty?: number | null
        }
        Update: {
          amount_estimated?: boolean
          amount_paise?: number
          client_id?: string
          counted_qty?: number
          created_at?: string
          created_by?: string
          damaged_qty?: number
          deleted_at?: number | null
          expected_qty?: number
          from_bill?: boolean
          group_item_id?: string | null
          id?: string
          item_id?: string
          reason?: string | null
          shop_id?: string
          sold_qty?: number
          stock_count_id?: string
          tenant_id?: string
          updated_at?: number
          variance_qty?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_count_lines_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_count_lines_tenant_id_stock_count_id_fkey"
            columns: ["tenant_id", "stock_count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          business_date: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          group_item_id: string | null
          id: string
          kind: string
          notes: string | null
          posted_at: string | null
          sale_invoice_id: string | null
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          voided_at: string | null
        }
        Insert: {
          business_date: string
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          group_item_id?: string | null
          id?: string
          kind?: string
          notes?: string | null
          posted_at?: string | null
          sale_invoice_id?: string | null
          shop_id: string
          status?: string
          tenant_id: string
          updated_at?: number
          voided_at?: string | null
        }
        Update: {
          business_date?: string
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          group_item_id?: string | null
          id?: string
          kind?: string
          notes?: string | null
          posted_at?: string | null
          sale_invoice_id?: string | null
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_counts_sale_fk"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "customer_invoice_outstanding"
            referencedColumns: ["tenant_id", "sale_invoice_id"]
          },
          {
            foreignKeyName: "stock_counts_sale_fk"
            columns: ["tenant_id", "sale_invoice_id"]
            isOneToOne: false
            referencedRelation: "sale_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_counts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_counts_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      stock_current: {
        Row: {
          available: number | null
          item_id: string
          on_hand: number
          qty_base: number | null
          reserved: number
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          available?: number | null
          item_id: string
          on_hand?: number
          qty_base?: number | null
          reserved?: number
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          available?: number | null
          item_id?: string
          on_hand?: number
          qty_base?: number | null
          reserved?: number
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_current_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_current_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          item_id: string
          qty_base: number
          sale_line_id: string | null
          shift_date: string | null
          shift_item_id: string | null
          shop_id: string
          source_id: string
          source_type: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id: string
          qty_base: number
          sale_line_id?: string | null
          shift_date?: string | null
          shift_item_id?: string | null
          shop_id: string
          source_id: string
          source_type: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          item_id?: string
          qty_base?: number
          sale_line_id?: string | null
          shift_date?: string | null
          shift_item_id?: string | null
          shop_id?: string
          source_id?: string
          source_type?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_item_same_tenant_fk"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_shop_same_tenant_fk"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_reservations: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          deleted_at: number | null
          expires_at: string
          id: string
          item_id: string
          order_id: string
          order_item_id: string
          qty_base: number
          release_reason: string | null
          released_at: string | null
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          expires_at: string
          id?: string
          item_id: string
          order_id: string
          order_item_id: string
          qty_base: number
          release_reason?: string | null
          released_at?: string | null
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: number | null
          expires_at?: string
          id?: string
          item_id?: string
          order_id?: string
          order_item_id?: string
          qty_base?: number
          release_reason?: string | null
          released_at?: string | null
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_reservations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_reservations_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_reservations_tenant_id_order_id_fkey"
            columns: ["tenant_id", "order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_reservations_tenant_id_order_item_id_fkey"
            columns: ["tenant_id", "order_item_id"]
            isOneToOne: false
            referencedRelation: "order_items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "stock_reservations_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      storefront_items: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          description: string | null
          id: string
          item_id: string
          published: boolean
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          description?: string | null
          id?: string
          item_id: string
          published?: boolean
          shop_id: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          description?: string | null
          id?: string
          item_id?: string
          published?: boolean
          shop_id?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "storefront_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_items_tenant_id_item_id_fkey"
            columns: ["tenant_id", "item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "storefront_items_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      storefront_settings: {
        Row: {
          banner_text: string | null
          client_id: string
          closed_message: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          delivery_enabled: boolean
          delivery_fee_paise: number
          delivery_note: string | null
          delivery_slots: Json
          display_name: string
          enabled: boolean
          free_delivery_above_paise: number | null
          id: string
          licence_line: string | null
          map_url: string | null
          max_lines: number
          min_delivery_paise: number | null
          min_order_paise: number
          order_hours: string | null
          pickup_enabled: boolean
          pickup_note: string | null
          public_contact: string | null
          reservation_minutes: number
          shop_address: string | null
          shop_id: string
          shop_open: boolean
          slug: string
          tenant_id: string
          updated_at: number
          upi_id: string | null
          upi_name: string | null
        }
        Insert: {
          banner_text?: string | null
          client_id: string
          closed_message?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          delivery_enabled?: boolean
          delivery_fee_paise?: number
          delivery_note?: string | null
          delivery_slots?: Json
          display_name: string
          enabled?: boolean
          free_delivery_above_paise?: number | null
          id?: string
          licence_line?: string | null
          map_url?: string | null
          max_lines?: number
          min_delivery_paise?: number | null
          min_order_paise?: number
          order_hours?: string | null
          pickup_enabled?: boolean
          pickup_note?: string | null
          public_contact?: string | null
          reservation_minutes?: number
          shop_address?: string | null
          shop_id: string
          shop_open?: boolean
          slug: string
          tenant_id: string
          updated_at?: number
          upi_id?: string | null
          upi_name?: string | null
        }
        Update: {
          banner_text?: string | null
          client_id?: string
          closed_message?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          delivery_enabled?: boolean
          delivery_fee_paise?: number
          delivery_note?: string | null
          delivery_slots?: Json
          display_name?: string
          enabled?: boolean
          free_delivery_above_paise?: number | null
          id?: string
          licence_line?: string | null
          map_url?: string | null
          max_lines?: number
          min_delivery_paise?: number | null
          min_order_paise?: number
          order_hours?: string | null
          pickup_enabled?: boolean
          pickup_note?: string | null
          public_contact?: string | null
          reservation_minutes?: number
          shop_address?: string | null
          shop_id?: string
          shop_open?: boolean
          slug?: string
          tenant_id?: string
          updated_at?: number
          upi_id?: string | null
          upi_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "storefront_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_settings_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      supplier_payment_schedules: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          due_day: number
          expected_amount_paise: number | null
          id: string
          note: string | null
          party_id: string
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          due_day: number
          expected_amount_paise?: number | null
          id?: string
          note?: string | null
          party_id: string
          shop_id: string
          status?: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          due_day?: number
          expected_amount_paise?: number | null
          id?: string
          note?: string | null
          party_id?: string
          shop_id?: string
          status?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "supplier_payment_schedules_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payment_schedules_tenant_id_party_id_fkey"
            columns: ["tenant_id", "party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "supplier_payment_schedules_tenant_id_shop_id_fkey"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      sync_conflicts: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          device_row_id: string
          id: string
          kind: string
          op_client_id: string | null
          payload: Json | null
          reason: string
          resolved_at: string | null
          server_ref: Json | null
          status: string
          target: string
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          device_row_id: string
          id?: string
          kind: string
          op_client_id?: string | null
          payload?: Json | null
          reason: string
          resolved_at?: string | null
          server_ref?: Json | null
          status?: string
          target: string
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          device_row_id?: string
          id?: string
          kind?: string
          op_client_id?: string | null
          payload?: Json | null
          reason?: string
          resolved_at?: string | null
          server_ref?: Json | null
          status?: string
          target?: string
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "sync_conflicts_device_row_id_fkey"
            columns: ["device_row_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_conflicts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sync_idempotency_keys: {
        Row: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          op_client_id: string
          operation: string
          payload: Json
          tenant_id: string
          updated_at: number
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          op_client_id: string
          operation: string
          payload: Json
          tenant_id: string
          updated_at?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          op_client_id?: string
          operation?: string
          payload?: Json
          tenant_id?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "sync_idempotency_keys_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_resets: {
        Row: {
          archived_tenant: string
          client_id: string | null
          counts: Json
          created_at: string
          created_by: string
          current_tenant: string
          deleted_at: number | null
          erase_backups: boolean
          id: string
          kind: string
          members: Json
          owner_id: string
          purge_after: string
          purged_at: string | null
          reset_at: string
          restored_at: string | null
          status: string
          storefront_was_enabled: boolean
          updated_at: number
        }
        Insert: {
          archived_tenant: string
          client_id?: string | null
          counts?: Json
          created_at?: string
          created_by?: string
          current_tenant: string
          deleted_at?: number | null
          erase_backups?: boolean
          id?: string
          kind: string
          members?: Json
          owner_id: string
          purge_after: string
          purged_at?: string | null
          reset_at?: string
          restored_at?: string | null
          status?: string
          storefront_was_enabled?: boolean
          updated_at?: number
        }
        Update: {
          archived_tenant?: string
          client_id?: string | null
          counts?: Json
          created_at?: string
          created_by?: string
          current_tenant?: string
          deleted_at?: number | null
          erase_backups?: boolean
          id?: string
          kind?: string
          members?: Json
          owner_id?: string
          purge_after?: string
          purged_at?: string | null
          reset_at?: string
          restored_at?: string | null
          status?: string
          storefront_was_enabled?: boolean
          updated_at?: number
        }
        Relationships: []
      }
      tenant_users: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          id: string
          role: string
          shop_ids: string[]
          status: string
          tenant_id: string
          updated_at: number
          user_id: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          role: string
          shop_ids?: string[]
          status?: string
          tenant_id: string
          updated_at?: number
          user_id: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          id?: string
          role?: string
          shop_ids?: string[]
          status?: string
          tenant_id?: string
          updated_at?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_users_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          address: string | null
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          gstin: string | null
          id: string
          name: string
          plan: string
          settings: Json
          slug: string
          status: string
          updated_at: number
        }
        Insert: {
          address?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          gstin?: string | null
          id?: string
          name: string
          plan?: string
          settings?: Json
          slug: string
          status?: string
          updated_at?: number
        }
        Update: {
          address?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: number | null
          gstin?: string | null
          id?: string
          name?: string
          plan?: string
          settings?: Json
          slug?: string
          status?: string
          updated_at?: number
        }
        Relationships: []
      }
    }
    Views: {
      audit_feed: {
        Row: {
          action: string | null
          after: Json | null
          before: Json | null
          created_at: string | null
          id: string | null
          row_id: string | null
          table_name: string | null
          tenant_id: string | null
          user_id: string | null
        }
        Relationships: []
      }
      customer_balances: {
        Row: {
          balance_paise: number | null
          customer_id: string | null
          tenant_id: string | null
        }
        Relationships: []
      }
      customer_invoice_outstanding: {
        Row: {
          allocated_paise: number | null
          business_date: string | null
          customer_id: string | null
          doc_no: string | null
          outstanding_paise: number | null
          sale_invoice_id: string | null
          tenant_id: string | null
          total_paise: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_invoices_tenant_id_customer_id_fkey"
            columns: ["tenant_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sale_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_ledger: {
        Row: {
          business_date: string | null
          created_at: string | null
          credit_paise: number | null
          customer_id: string | null
          debit_paise: number | null
          entry_type: string | null
          ref_id: string | null
          reference: string | null
          tenant_id: string | null
        }
        Relationships: []
      }
      purchase_bill_outstanding: {
        Row: {
          allocated_paise: number | null
          bill_no: string | null
          business_date: string | null
          net_outstanding_paise: number | null
          outstanding_paise: number | null
          party_id: string | null
          purchase_bill_id: string | null
          returned_paise: number | null
          shop_id: string | null
          tenant_id: string | null
          total_paise: number | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_bills_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_party_same_tenant_fk"
            columns: ["tenant_id", "party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_bills_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_shop_same_tenant_fk"
            columns: ["tenant_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "purchase_bills_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_invite: {
        Args: { p_client_id: string; p_token: string }
        Returns: string
      }
      add_document_remark: {
        Args: {
          p_body: string
          p_client_id: string
          p_doc_id: string
          p_doc_kind: string
          p_shop_id: string
        }
        Returns: string
      }
      adjust_order: {
        Args: {
          p_changes: Json
          p_order_id: string
          p_reason: string
          p_revision: number
        }
        Returns: Json
      }
      ai_catalog: { Args: { p_q: string }; Returns: Json }
      ai_crash_reports: { Args: { p_days?: number }; Returns: Json }
      ai_draft_photo: {
        Args: { p_base64: string; p_draft_id: string; p_mime: string }
        Returns: Json
      }
      ai_draft_upsert: { Args: { p_draft: Json }; Returns: Json }
      ai_drafts_mine: { Args: { p_status: string }; Returns: Json }
      ai_hint_save: { Args: { p_hint: Json }; Returns: Json }
      ai_learned: { Args: { p_supplier: string }; Returns: Json }
      ai_scan_photo: { Args: { p_photo_id: string }; Returns: Json }
      ai_scan_problem: {
        Args: { p_draft_id: string; p_reason: string }
        Returns: Json
      }
      ai_scans: { Args: never; Returns: Json }
      ai_suppliers: { Args: { p_q: string }; Returns: Json }
      allocate_customer_payment_v2: {
        Args: { p_allocations: Json; p_client_id: string; p_payment_id: string }
        Returns: Json
      }
      allocate_supplier_payment: {
        Args: { p_allocations: Json; p_client_id: string; p_payment_id: string }
        Returns: Json
      }
      archive_customer: { Args: { p_customer_id: string }; Returns: string }
      archive_master: {
        Args: { p_id: string; p_table: string }
        Returns: string
      }
      archive_party: { Args: { p_party_id: string }; Returns: string }
      bill_reader_memory: { Args: { p_shop_id: string }; Returns: Json }
      bx_purchase_line_total: {
        Args: {
          p_discount_bp: number
          p_gst_bp: number
          p_price: number
          p_qty: number
        }
        Returns: number
      }
      c0_post_purchase_body: {
        Args: {
          p_bill_image_path?: string
          p_bill_no: string
          p_business_date: string
          p_client_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_party_id: string
          p_shop_id: string
        }
        Returns: string
      }
      c0_post_return_body: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_lines: Json
          p_notes?: string
          p_return_type: string
          p_source_id: string
        }
        Returns: string
      }
      c0_post_sale_body: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_notes?: string
          p_payments?: Json
          p_shop_id: string
        }
        Returns: string
      }
      c0_record_customer_payment_body: {
        Args: {
          p_allocations: Json
          p_amount_paise: number
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_mode: string
          p_reference: string
          p_shop_id: string
        }
        Returns: string
      }
      c0_void_payment_body: { Args: { p_payment_id: string }; Returns: string }
      c0_void_purchase_body: {
        Args: { p_client_id: string; p_purchase_id: string }
        Returns: string
      }
      c0_void_return_body: {
        Args: {
          p_client_id: string
          p_return_id: string
          p_return_type: string
        }
        Returns: string
      }
      c0_void_sale_body: {
        Args: { p_client_id: string; p_sale_id: string }
        Returns: string
      }
      c1_assert_request_uuid: { Args: { p_client_id: string }; Returns: string }
      c1_assert_supplier_read: { Args: { p_shop_id: string }; Returns: string }
      c1_check_bill_targets: {
        Args: {
          p_allocations: Json
          p_floor_date: string
          p_party: string
          p_shop: string
          p_tenant: string
        }
        Returns: number
      }
      c1_shop_visible: { Args: { p_shop: string }; Returns: boolean }
      c3_assert_receipt_input: {
        Args: { p_amount: number; p_mode: string; p_reference: string }
        Returns: undefined
      }
      c3_check_invoice_targets: {
        Args: {
          p_allocations: Json
          p_customer: string
          p_floor_date: string
          p_shop: string
          p_tenant: string
        }
        Returns: number
      }
      c3_insert_customer_payment: {
        Args: {
          p_allocs: Json
          p_amount: number
          p_customer: string
          p_date: string
          p_floor_date: string
          p_legacy_input: Json
          p_mode: string
          p_payment_client_id: string
          p_reference: string
          p_shop: string
          p_tenant: string
        }
        Returns: Json
      }
      carton_line_price: {
        Args: { p_line: Json; p_shop: string; p_tenant: string }
        Returns: number
      }
      carton_pack_of: {
        Args: {
          p_item: Database["public"]["Tables"]["items"]["Row"]
          p_line: Json
        }
        Returns: number
      }
      carton_price_now: {
        Args: {
          p_item: string
          p_kind: string
          p_pack: number
          p_shop: string
          p_tenant: string
        }
        Returns: number
      }
      check_invariants: { Args: never; Returns: Json }
      create_ai_key: { Args: { p_shop_id: string }; Returns: Json }
      create_billing_group: {
        Args: {
          p_client_id: string
          p_item_id: string
          p_name: string
          p_new_id: string
          p_pack_qty: number
          p_pack_unit: string
          p_prices: Json
          p_shop_id: string
        }
        Returns: Json
      }
      create_invite: {
        Args: { p_role: string; p_shop_ids: string[] }
        Returns: {
          expires_at: string
          id: string
          token: string
        }[]
      }
      create_item_v2: {
        Args: { p_client_id: string; p_item: Json; p_item_id: string }
        Returns: Json
      }
      create_stock_count: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_lines: Json
          p_notes: string
          p_shop_id: string
        }
        Returns: string
      }
      create_tenant: {
        Args: {
          p_client_id: string
          p_name: string
          p_shop_name: string
          p_slug: string
        }
        Returns: string
      }
      current_membership: {
        Args: never
        Returns: {
          role: string
          shop_ids: string[]
          tenant_id: string
        }[]
      }
      current_role: { Args: never; Returns: string }
      current_shop_ids: { Args: never; Returns: string[] }
      current_tenant_id: { Args: never; Returns: string }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      d1_aging_json: {
        Args: {
          p_accounts: Json
          p_as_of: string
          p_docs: Json
          p_shop: string
        }
        Returns: Json
      }
      d1_assert_as_of: {
        Args: { p_as_of: string; p_shop_id: string }
        Returns: undefined
      }
      dpdp_redact_json: { Args: { p: Json; p_keys: string[] }; Returns: Json }
      dr_can_see: { Args: { p_kind: string; p_shop: string }; Returns: boolean }
      dr_current_purchase: { Args: { p_bill: string }; Returns: string }
      dr_lock_remark: {
        Args: { p_remark_id: string }
        Returns: {
          body: string
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          doc_kind: string
          id: string
          purchase_bill_id: string | null
          sale_invoice_id: string | null
          settled_at: string | null
          settled_by: string | null
          shop_id: string
          status: string
          tenant_id: string
          updated_at: number
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "document_remarks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      dsb_ai_auth: {
        Args: { p_fn: string }
        Returns: {
          client_id: string
          created_at: string
          created_by: string
          deleted_at: number | null
          expires_at: string
          id: string
          key_hash: string
          last_used_at: string | null
          revoked_at: string | null
          shop_id: string
          tenant_id: string
          updated_at: number
        }
        SetofOptions: {
          from: "*"
          to: "ai_keys"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      dsb_alias_norm: { Args: { p: string }; Returns: string }
      dsb_assert_safe_paise: {
        Args: { p_signed?: boolean; p_value: number }
        Returns: undefined
      }
      dsb_bill_code_candidate: { Args: never; Returns: string }
      dsb_bill_photo_bytes: {
        Args: { p_base64: string; p_mime: string }
        Returns: string
      }
      dsb_client_error: {
        Args: { p_message: string; p_sqlstate: string }
        Returns: string
      }
      dsb_crash_number: {
        Args: { p_else: number; p_max: number; p_text: string }
        Returns: number
      }
      dsb_customer_has_history: {
        Args: { p_customer_id: string }
        Returns: boolean
      }
      dsb_draft_day: { Args: { p_from: Json; p_key: string }; Returns: string }
      dsb_draft_id: {
        Args: { p_at: string; p_from: Json; p_key: string }
        Returns: string
      }
      dsb_draft_lines: {
        Args: {
          p_draft_id: string
          p_lines: Json
          p_tenant: string
          p_version: number
        }
        Returns: undefined
      }
      dsb_draft_number: {
        Args: {
          p_at: string
          p_from: Json
          p_key: string
          p_max: number
          p_min: number
          p_need: boolean
          p_scale: number
        }
        Returns: number
      }
      dsb_draft_text: {
        Args: { p_at: string; p_from: Json; p_key: string; p_max: number }
        Returns: string
      }
      dsb_draft_yes: { Args: { p_from: Json; p_key: string }; Returns: boolean }
      dsb_lock_request: {
        Args: { p_client_id: string; p_operation: string; p_tenant: string }
        Returns: undefined
      }
      dsb_lock_shop_finance: {
        Args: { p_shop: string; p_tenant: string }
        Returns: undefined
      }
      dsb_new_bill_code: {
        Args: { p_lock: boolean; p_shop: string }
        Returns: string
      }
      dsb_normalize_allocations: {
        Args: { p_allocations: Json; p_target_field: string }
        Returns: Json
      }
      dsb_party_canonical: { Args: { p_party_id: string }; Returns: string }
      dsb_party_merge_move: {
        Args: { p_new: unknown; p_old: unknown }
        Returns: boolean
      }
      dsb_photo_strip_more: { Args: { p_strip: Json }; Returns: Json }
      dsb_photo_strip_ok: { Args: { p_strip: Json }; Returns: boolean }
      dsb_request_result: {
        Args: {
          p_client_id: string
          p_operation: string
          p_request: Json
          p_shop: string
          p_tenant: string
        }
        Returns: Json
      }
      dsb_start_reader: {
        Args: { p_ms: number; p_routine: string; p_token: string }
        Returns: number
      }
      dsb_supplier_has_history: {
        Args: { p_party_id: string }
        Returns: boolean
      }
      edit_document_remark: {
        Args: {
          p_body: string
          p_expected_version: number
          p_remark_id: string
        }
        Returns: number
      }
      edit_purchase_bill: {
        Args: { p_bill: Json; p_client_id: string; p_original_id: string }
        Returns: Json
      }
      edit_purchase_bill_if_unchanged: {
        Args: {
          p_base_version: string
          p_bill: Json
          p_client_id: string
          p_original_id: string
        }
        Returns: Json
      }
      erase_customer_personal_data: {
        Args: { p_customer_id: string; p_reason: string }
        Returns: undefined
      }
      expire_due_orders: { Args: { p_shop_id: string }; Returns: number }
      fifo_events: {
        Args: {
          p_from: string
          p_items: string[]
          p_shop_id: string
          p_tenant: string
          p_to: string
        }
        Returns: {
          adj: string
          comp: string
          d: string
          first_unit: number
          item_id: string
          kind: string
          known: boolean
          ko: number
          line_no: number
          oid: string
          other: string
          pool: string
          qty: number
          ts: string
          unit: number
          wanted: boolean
        }[]
      }
      fifo_take_cost: {
        Args: {
          p_item: string
          p_qty: number
          p_shop_id: string
          p_tenant: string
        }
        Returns: {
          est_unit: number
          known_raw: number
          unknown_qty: number
        }[]
      }
      fill_bill_scan: {
        Args: { p_draft: Json; p_draft_id: string }
        Returns: Json
      }
      find_bills_by_code: {
        Args: { p_query: string; p_shop_id: string }
        Returns: {
          bill_code: string
          business_date: string
          doc_no: string
          id: string
          kind: string
          party_id: string
          status: string
          total_paise: number
        }[]
      }
      find_order: {
        Args: { p_phone: string; p_ref: string; p_slug: string }
        Returns: Json
      }
      find_supplier_bill_duplicates: {
        Args: {
          p_bill_no: string
          p_business_date?: string
          p_party_id: string
          p_shop_id: string
          p_total_paise: number
        }
        Returns: Json
      }
      fulfil_order: {
        Args: {
          p_customer_id?: string
          p_order_id: string
          p_payments: Json
          p_revision: number
        }
        Returns: Json
      }
      get_customer_aging_report: {
        Args: { p_as_of: string; p_shop_id: string }
        Returns: {
          customer_id: string
          customer_name: string
          days_1_30_paise: number
          days_31_60_paise: number
          days_61_90_paise: number
          days_90_plus_paise: number
          not_due_paise: number
          total_outstanding_paise: number
        }[]
      }
      get_customer_aging_report_v2: {
        Args: { p_as_of: string; p_shop_id: string }
        Returns: Json
      }
      get_day_book: {
        Args: { p_from: string; p_shop_id: string; p_to: string }
        Returns: {
          business_date: string
          expenses_paise: number
          net_cashflow_paise: number
          payments_paise: number
          purchases_paise: number
          receipts_paise: number
          sales_paise: number
        }[]
      }
      get_financial_request: {
        Args: { p_client_id: string; p_operation: string; p_shop_id: string }
        Returns: Json
      }
      get_group_stock: { Args: { p_shop_id: string }; Returns: Json }
      get_gst_summary: {
        Args: { p_from: string; p_shop_id: string; p_to: string }
        Returns: {
          gross_purchases_paise: number
          gross_sales_paise: number
          tax_rate_bp: number
          taxable_purchases_paise: number
          taxable_sales_paise: number
        }[]
      }
      get_gstr1_filings: {
        Args: { p_shop_id: string }
        Returns: {
          changed: boolean
          filed_at: string
          now_tax_paise: number
          now_taxable_paise: number
          period: string
          tax_paise: number
          taxable_paise: number
        }[]
      }
      get_gstr1_lines: {
        Args: { p_from: string; p_shop_id: string; p_to: string }
        Returns: {
          business_date: string
          buyer_gstin: string
          buyer_name: string
          doc_id: string
          doc_no: string
          doc_total_paise: number
          hsn: string
          kind: string
          orig_date: string
          orig_doc_no: string
          qty: number
          rate_bp: number
          tax_paise: number
          taxable_paise: number
          unit_name: string
        }[]
      }
      get_item_sales_report: {
        Args: { p_from: string; p_shop_id: string; p_to: string }
        Returns: {
          gross_sales_paise: number
          item_id: string
          item_name: string
          net_qty: number
          net_sales_paise: number
          qty_returned: number
          qty_sold: number
        }[]
      }
      get_latest_backup_status: {
        Args: never
        Returns: {
          app_version: string
          destinations: Json
          finished_at: string
          schema_version: number
          status: string
        }[]
      }
      get_low_stock_report: {
        Args: { p_shop_id: string }
        Returns: {
          item_id: string
          item_name: string
          min_stock: number
          on_hand: number
          shortfall: number
          unit_name: string
        }[]
      }
      get_near_expiry: {
        Args: { p_days: number; p_shop_id: string }
        Returns: {
          bill_date: string
          bill_no: string
          days_left: number
          expiry_date: string
          item_id: string
          item_name: string
          line_qty: number
          on_hand: number
          unit_name: string
        }[]
      }
      get_opening_settlement_options: {
        Args: { p_shop_id: string }
        Returns: Json
      }
      get_party_ledger: {
        Args: { p_from?: string; p_party_id: string; p_to?: string }
        Returns: {
          business_date: string
          credit_paise: number
          debit_paise: number
          document: string
          entry_type: string
          running_balance_paise: number
        }[]
      }
      get_party_ledger_v2: {
        Args: {
          p_from: string
          p_party_id: string
          p_shop_id: string
          p_to: string
        }
        Returns: Json
      }
      get_party_merge_preview: {
        Args: {
          p_shop_id: string
          p_source_party_id: string
          p_target_party_id: string
        }
        Returns: Json
      }
      get_profit_report: {
        Args: { p_from: string; p_shop_id: string; p_to: string }
        Returns: Json
      }
      get_purchase_bill_version: {
        Args: { p_bill_id: string }
        Returns: string
      }
      get_purchase_register: {
        Args: { p_from: string; p_shop_id: string; p_to: string }
        Returns: {
          bill_id: string
          business_date: string
          discount_paise: number
          doc_no: string
          extra_charges_paise: number
          party_name: string
          round_off_paise: number
          status: string
          subtotal_paise: number
          total_paise: number
        }[]
      }
      get_shop_day_reconciliation: {
        Args: { p_business_date: string; p_shop_id: string }
        Returns: Json
      }
      get_space_usage: { Args: never; Returns: Json }
      get_stock_valuation: {
        Args: { p_shop_id: string }
        Returns: {
          cost_paise: number
          item_id: string
          item_name: string
          qty_base: number
          value_paise: number
        }[]
      }
      get_supplier_aging_report_v2: {
        Args: { p_as_of: string; p_shop_id: string }
        Returns: Json
      }
      get_supplier_duplicate_bills: {
        Args: { p_party_id: string; p_shop_id: string }
        Returns: Json
      }
      get_supplier_outstanding: { Args: { p_shop_id: string }; Returns: Json }
      get_supplier_pay_context: { Args: { p_shop_id: string }; Returns: Json }
      get_supplier_payments_due: {
        Args: { p_on: string; p_shop_id: string }
        Returns: {
          days_overdue: number
          due_date: string
          due_day: number
          expected_amount_paise: number
          paid_this_month_paise: number
          party_id: string
          party_name: string
          remaining_paise: number
          schedule_id: string
        }[]
      }
      group_count_now: {
        Args: {
          p_group: string
          p_item: string
          p_shop: string
          p_tenant: string
        }
        Returns: {
          at: string
          bill_id: string
          counted: number
          forward: number
          sold: number
        }[]
      }
      group_cover: {
        Args: {
          p_date?: string
          p_items: string[]
          p_qty: number[]
          p_sale: boolean
          p_shop: string
          p_tenant: string
        }
        Returns: undefined
      }
      group_family: {
        Args: { p_items: string[]; p_tenant: string }
        Returns: string[]
      }
      group_links: {
        Args: { p_shop: string; p_tenant: string }
        Returns: {
          g: string
          item_id: string
          root: string
        }[]
      }
      group_lock: {
        Args: { p_items: string[]; p_shop: string; p_tenant: string }
        Returns: undefined
      }
      group_prices_to: {
        Args: {
          p_check: boolean
          p_group: Database["public"]["Tables"]["items"]["Row"]
          p_item: Database["public"]["Tables"]["items"]["Row"]
          p_shop: string
        }
        Returns: number
      }
      group_reopen: {
        Args: { p_lines: string[]; p_tenant: string }
        Returns: undefined
      }
      group_reopen_late: {
        Args: { p_groups: string[]; p_made: string; p_tenant: string }
        Returns: undefined
      }
      group_shift: {
        Args: {
          p_date?: string
          p_from: string
          p_qty: number
          p_shop: string
          p_source: string
          p_tenant: string
          p_to: string
        }
        Returns: undefined
      }
      group_sold_since: {
        Args: {
          p_group: string
          p_item: string
          p_shop: string
          p_since: string
          p_tenant: string
        }
        Returns: number
      }
      group_split_open: {
        Args: { p_group: string; p_item: string; p_tenant: string }
        Returns: boolean
      }
      group_take: {
        Args: {
          p_group: string
          p_qty: number
          p_shop: string
          p_tenant: string
        }
        Returns: {
          item_id: string
          qty: number
        }[]
      }
      has_perm: { Args: { p_code: string }; Returns: boolean }
      import_legacy_dsb_master: {
        Args: { p_client_id: string; p_plan: Json; p_shop_id: string }
        Returns: Json
      }
      item_level_of: {
        Args: {
          p_factor: number
          p_item: Database["public"]["Tables"]["items"]["Row"]
        }
        Returns: number
      }
      item_unit_factor: {
        Args: {
          p_item: Database["public"]["Tables"]["items"]["Row"]
          p_level: number
        }
        Returns: number
      }
      k8_gstr1_fingerprint: {
        Args: { p_period: string; p_shop_id: string }
        Returns: Record<string, unknown>
      }
      leave_bill_to_claude: { Args: { p_draft_id: string }; Returns: undefined }
      link_purchase_draft: {
        Args: {
          p_draft_id: string
          p_expected_version: number
          p_purchase_bill_id: string
        }
        Returns: undefined
      }
      list_carton_prices: {
        Args: { p_shop_id: string }
        Returns: {
          item_id: string
          kind: string
          pack: number
          price_paise: number
        }[]
      }
      list_carton_stock: {
        Args: { p_item_ids?: string[]; p_shop_id: string }
        Returns: {
          item_id: string
          newest: boolean
          pack: number
          pieces: number
          seq: number
        }[]
      }
      list_document_remarks: {
        Args: { p_doc_id: string; p_doc_kind: string }
        Returns: {
          body: string
          created_at: string
          created_by: string
          doc_id: string
          from_earlier_bill: boolean
          remark_id: string
          settled_at: string
          settled_by: string
          status: string
          version: number
        }[]
      }
      list_open_remarks: {
        Args: { p_shop_id: string }
        Returns: {
          body: string
          business_date: string
          created_at: string
          doc_id: string
          doc_kind: string
          doc_no: string
          doc_status: string
          party_name: string
          remark_id: string
          version: number
        }[]
      }
      list_reset_points: { Args: never; Returns: Json }
      list_tenant_users_admin: {
        Args: never
        Returns: {
          display_name: string
          email: string
          role: string
          status: string
          user_id: string
        }[]
      }
      mark_gstr1_filed: {
        Args: { p_client_id: string; p_period: string; p_shop_id: string }
        Returns: string
      }
      merge_parties: {
        Args: {
          p_client_id: string
          p_source_party_id: string
          p_target_party_id: string
        }
        Returns: string
      }
      next_doc_no: {
        Args: { p_series: string; p_shop_id: string }
        Returns: number
      }
      o2_payment_assigned: {
        Args: { p_payment: string; p_tenant: string }
        Returns: number
      }
      obc_bill_version: {
        Args: { p_bill: string; p_tenant: string }
        Returns: string
      }
      obp_bill_version: {
        Args: { p_bill: string; p_tenant: string }
        Returns: string
      }
      obp_owed: { Args: { p_party: string; p_shop: string }; Returns: number }
      obp_supplier_version: {
        Args: { p_party: string; p_tenant: string }
        Returns: string
      }
      order_caller_digest: { Args: never; Returns: string }
      order_expire_due: {
        Args: { p_limit?: number; p_shop: string }
        Returns: number
      }
      order_expire_one: { Args: { p_order: string }; Returns: boolean }
      order_release_holds: {
        Args: { p_order: string; p_reason: string }
        Returns: undefined
      }
      pay_supplier_if_unchanged: {
        Args: {
          p_allocations: Json
          p_amount_paise: number
          p_base_versions: Json
          p_business_date: string
          p_client_id: string
          p_mode: string
          p_party_id: string
          p_reference: string
          p_shop_id: string
        }
        Returns: Json
      }
      pc_below_cost: {
        Args: {
          p_item: string
          p_level: number
          p_price: number
          p_shop: string
          p_tenant: string
        }
        Returns: boolean
      }
      pc_level_factor: {
        Args: { p_conv1: number; p_conv2: number; p_level: number }
        Returns: number
      }
      phase3_assert_shop: { Args: { p_shop_id: string }; Returns: string }
      phase4_current_price: {
        Args: {
          p_item: string
          p_kind: string
          p_level: number
          p_shop: string
          p_tenant: string
        }
        Returns: number
      }
      phase4_payment_kind_for_sale: {
        Args: { p_customer_id: string }
        Returns: string
      }
      phase4_post_sale_unlocked: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_notes?: string
          p_payments?: Json
          p_shop_id: string
        }
        Returns: string
      }
      phase4_record_customer_payment_unlocked: {
        Args: {
          p_allocations: Json
          p_amount_paise: number
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_mode: string
          p_reference: string
          p_shop_id: string
        }
        Returns: string
      }
      phase5_assert_schema: {
        Args: { p_schema_version: number }
        Returns: undefined
      }
      phase5_assert_sync_device: {
        Args: { p_device_id: string }
        Returns: string
      }
      phase5_record_sync_conflict: {
        Args: {
          p_client_id: string
          p_device_id: string
          p_kind: string
          p_op_client_id: string
          p_payload: Json
          p_reason: string
          p_schema_version: number
          p_server_ref: Json
          p_target: string
        }
        Returns: string
      }
      phase5_resolve_sync_conflict: {
        Args: { p_device_id: string; p_id: string; p_schema_version: number }
        Returns: undefined
      }
      phase5_set_offline_finalization_policy: {
        Args: { p_allow_cashier: boolean }
        Returns: boolean
      }
      phase5_sync_ack: {
        Args: { p_cursors: Json; p_device_id: string; p_schema_version: number }
        Returns: undefined
      }
      phase5_sync_post_sale: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_device_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_notes?: string
          p_payments?: Json
          p_schema_version: number
          p_shop_id: string
        }
        Returns: Json
      }
      phase5_sync_pull: {
        Args: {
          p_cursors?: Json
          p_device_id: string
          p_schema_version: number
          p_shop_id: string
        }
        Returns: Json
      }
      phase6_assert_report_access: { Args: never; Returns: string }
      phase6_export_tenant: { Args: { p_shop_id: string }; Returns: Json }
      phase6_export_tenant_v3_base: {
        Args: { p_shop_id: string }
        Returns: Json
      }
      phase6_export_tenant_v4_base: {
        Args: { p_shop_id: string }
        Returns: Json
      }
      phase65_assert_quantity_lines: {
        Args: { p_lines: Json }
        Returns: undefined
      }
      phase65_post_purchase_unlocked: {
        Args: {
          p_bill_image_path?: string
          p_bill_no: string
          p_business_date: string
          p_client_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_party_id: string
          p_shop_id: string
        }
        Returns: string
      }
      phase65_post_return_unlocked: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_lines: Json
          p_notes?: string
          p_return_type: string
          p_source_id: string
        }
        Returns: string
      }
      phase65_purchase_line_cap: {
        Args: { p_line_id: string }
        Returns: number
      }
      phase65_sale_line_cap: { Args: { p_line_id: string }; Returns: number }
      phase65_sync_post_return: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_device_id: string
          p_lines: Json
          p_notes?: string
          p_return_type: string
          p_schema_version: number
          p_source_id: string
        }
        Returns: Json
      }
      phase65_sync_return_snapshot: {
        Args: {
          p_device_id: string
          p_return_id: string
          p_return_type: string
          p_schema_version: number
        }
        Returns: Json
      }
      phase65_sync_return_sources: {
        Args: {
          p_device_id: string
          p_schema_version: number
          p_shop_id: string
        }
        Returns: Json
      }
      phase65_sync_void_return: {
        Args: {
          p_client_id: string
          p_device_id: string
          p_return_id: string
          p_return_type: string
          p_schema_version: number
        }
        Returns: Json
      }
      place_order: {
        Args: {
          p_contact: Json
          p_delivery_slot: string
          p_fulfilment: string
          p_lines: Json
          p_note?: string
          p_request_id: string
          p_slug: string
          p_token: string
        }
        Returns: Json
      }
      post_expense: {
        Args: {
          p_amount_paise: number
          p_business_date: string
          p_category: string
          p_client_id: string
          p_description: string
          p_mode: string
          p_reference: string
          p_shop_id: string
        }
        Returns: string
      }
      post_group_count: {
        Args: {
          p_client_id: string
          p_group_id: string
          p_lines: Json
          p_notes: string
          p_shop_id: string
          p_sold_base: number
          p_sold_paise: number
        }
        Returns: Json
      }
      post_purchase: {
        Args: {
          p_bill_image_path?: string
          p_bill_no: string
          p_business_date: string
          p_client_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_party_id: string
          p_shop_id: string
        }
        Returns: string
      }
      post_purchase_v2: {
        Args: { p_bill: Json; p_client_id: string; p_shop_id: string }
        Returns: Json
      }
      post_quick_purchase: {
        Args: { p_bill: Json; p_client_id: string; p_shop_id: string }
        Returns: Json
      }
      post_repack: {
        Args: {
          p_bulk_item_id: string
          p_bulk_qty_base: number
          p_client_id: string
          p_note: string
          p_packed_item_id: string
          p_packed_qty_base: number
          p_shop_id: string
        }
        Returns: string
      }
      post_return: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_lines: Json
          p_notes?: string
          p_return_type: string
          p_source_id: string
        }
        Returns: string
      }
      post_sale: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_notes?: string
          p_payments?: Json
          p_shop_id: string
        }
        Returns: string
      }
      post_stock_close: {
        Args: {
          p_client_id: string
          p_lines: Json
          p_notes: string
          p_shop_id: string
        }
        Returns: Json
      }
      post_stock_count: {
        Args: { p_stock_count_id: string }
        Returns: undefined
      }
      price_check: {
        Args: {
          p_item_id: string
          p_kind: string
          p_price_paise: number
          p_shop_id: string
          p_unit_level: number
        }
        Returns: string
      }
      profit_line_costs: {
        Args: {
          p_from: string
          p_items?: string[]
          p_shop_id: string
          p_take?: number
          p_tenant: string
          p_to: string
        }
        Returns: {
          d: string
          est_cost: number
          est_qty: number
          est_unit: number
          item_id: string
          kind: string
          known_cost: number
          known_raw: number
          line_id: string
          pool: string
          qty: number
          ts: string
          unknown_qty: number
        }[]
      }
      public_catalog: {
        Args: {
          p_after_id?: string
          p_after_name?: string
          p_category?: string
          p_limit?: number
          p_query?: string
          p_slug: string
        }
        Returns: Json
      }
      public_catalog_categories: { Args: { p_slug: string }; Returns: Json }
      public_item_image_path: {
        Args: { p_item: string; p_slug: string }
        Returns: string
      }
      public_order_status: {
        Args: { p_ref: string; p_token: string }
        Returns: Json
      }
      public_storefront: { Args: { p_slug: string }; Returns: Json }
      purchase_booked: {
        Args: { p_bill: string }
        Returns: {
          at: string
          item_id: string
          qty: number
        }[]
      }
      purchase_draft_photo: { Args: { p_draft_id: string }; Returns: Json }
      purchase_draft_photo_pages: {
        Args: { p_draft_id: string }
        Returns: Json
      }
      purchase_draft_photos_kept: {
        Args: { p_draft_id: string; p_photo_ids: string[] }
        Returns: undefined
      }
      purchase_first_at: { Args: { p_bill: string }; Returns: string }
      purge_ai_draft_photos: { Args: never; Returns: Json }
      purge_due_resets: { Args: never; Returns: Json }
      r0_round_off: { Args: { p_total: number }; Returns: number }
      r0_sync_post_sale: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_device_id: string
          p_discount_paise: number
          p_extra_charges_paise: number
          p_lines: Json
          p_notes: string
          p_payments: Json
          p_schema_version: number
          p_shop_id: string
        }
        Returns: Json
      }
      record_account_opening: {
        Args: {
          p_account_id: string
          p_account_kind: string
          p_amount_paise: number
          p_as_of_date: string
          p_client_id: string
          p_reason: string
          p_shop_id: string
        }
        Returns: string
      }
      record_customer_payment: {
        Args: {
          p_allocations: Json
          p_amount_paise: number
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_mode: string
          p_reference: string
          p_shop_id: string
        }
        Returns: string
      }
      record_customer_payment_v2: {
        Args: {
          p_allocations: Json
          p_amount_paise: number
          p_business_date: string
          p_client_id: string
          p_customer_id: string
          p_mode: string
          p_reference: string
          p_shop_id: string
        }
        Returns: string
      }
      record_supplier_payment: {
        Args: {
          p_allocations: Json
          p_amount_paise: number
          p_business_date: string
          p_client_id: string
          p_mode: string
          p_party_id: string
          p_reference: string
          p_shop_id: string
        }
        Returns: string
      }
      register_device: {
        Args: { p_app_version: string; p_device_id: string }
        Returns: string
      }
      reject_purchase_draft: {
        Args: { p_draft_id: string; p_note: string }
        Returns: undefined
      }
      release_supplier_allocation: {
        Args: { p_allocation_id: string; p_client_id: string; p_reason: string }
        Returns: string
      }
      remove_bill_reader: { Args: { p_shop_id: string }; Returns: undefined }
      remove_bill_scan: { Args: { p_draft_id: string }; Returns: undefined }
      remove_item_alias: { Args: { p_alias_id: string }; Returns: undefined }
      remove_supplier_payment_schedule: {
        Args: { p_schedule_id: string }
        Returns: string
      }
      remove_tenant_user: { Args: { p_user_id: string }; Returns: undefined }
      reopen_document_remark: { Args: { p_remark_id: string }; Returns: number }
      report_crashes: { Args: { p_reports: Json }; Returns: number }
      reset_shop: {
        Args: { p_client_id: string; p_confirm: string }
        Returns: Json
      }
      restore_item: { Args: { p_item_id: string }; Returns: string }
      restore_reset_point: {
        Args: { p_client_id: string; p_confirm: string; p_reset_id: string }
        Returns: Json
      }
      revoke_ai_key: { Args: { p_key_id: string }; Returns: undefined }
      revoke_device: { Args: { p_id: string }; Returns: undefined }
      revoke_invite: { Args: { p_id: string }; Returns: undefined }
      save_item_alias: {
        Args: { p_alias: string; p_client_id: string; p_item_id: string }
        Returns: string
      }
      send_bill_scan: {
        Args: { p_client_id: string; p_pages: Json; p_shop_id: string }
        Returns: Json
      }
      send_bill_scan_about: {
        Args: {
          p_about: Json
          p_client_id: string
          p_pages: Json
          p_shop_id: string
        }
        Returns: Json
      }
      set_bill_reader: {
        Args: { p_address: string; p_shop_id: string; p_token: string }
        Returns: undefined
      }
      set_bill_scan_about: {
        Args: { p_about: Json; p_draft_id: string }
        Returns: undefined
      }
      set_carton_price: {
        Args: {
          p_client_id: string
          p_item_id: string
          p_kind: string
          p_pack: number
          p_price_paise: number
          p_shop_id: string
        }
        Returns: string
      }
      set_carton_stock: {
        Args: {
          p_client_id: string
          p_item_id: string
          p_shop_id: string
          p_sizes: Json
        }
        Returns: string
      }
      set_device_label: {
        Args: { p_id: string; p_label: string }
        Returns: undefined
      }
      set_item_group: {
        Args: {
          p_group_id: string
          p_item_id: string
          p_shop_id: string
          p_take_price?: boolean
        }
        Returns: Json
      }
      set_item_price: {
        Args: {
          p_client_id: string
          p_item_id: string
          p_kind: string
          p_price_paise: number
          p_shop_id: string
          p_unit_level: number
        }
        Returns: string
      }
      set_item_tax_rate: {
        Args: { p_item_id: string; p_tax_rate_bp: number }
        Returns: number
      }
      set_order_status: {
        Args: {
          p_order_id: string
          p_reason?: string
          p_revision: number
          p_to: string
        }
        Returns: Json
      }
      set_purchase_line_expiry: {
        Args: { p_client_id: string; p_expiry: string; p_line_id: string }
        Returns: string
      }
      set_reset_erase_backups: {
        Args: { p_erase: boolean; p_reset_id: string }
        Returns: boolean
      }
      set_sale_prices: {
        Args: { p_prices: Json; p_shop_id: string }
        Returns: Json
      }
      set_storefront_extras: {
        Args: { p_extras: Json; p_shop_id: string }
        Returns: undefined
      }
      set_storefront_items: {
        Args: { p_client_id: string; p_items: Json; p_shop_id: string }
        Returns: number
      }
      set_storefront_settings: {
        Args: { p_client_id: string; p_settings: Json; p_shop_id: string }
        Returns: string
      }
      set_storefront_upi: {
        Args: { p_shop_id: string; p_upi_id: string; p_upi_name: string }
        Returns: undefined
      }
      set_supplier_payment_schedule: {
        Args: {
          p_active: boolean
          p_client_id: string
          p_due_day: number
          p_expected_amount_paise: number
          p_note: string
          p_party_id: string
          p_shop_id: string
        }
        Returns: string
      }
      set_user_role: {
        Args: { p_role: string; p_user_id: string }
        Returns: undefined
      }
      set_user_status: {
        Args: { p_status: string; p_user_id: string }
        Returns: undefined
      }
      settle_document_remark: { Args: { p_remark_id: string }; Returns: number }
      settle_opening: {
        Args: {
          p_amount_paise: number
          p_client_id: string
          p_opening_id: string
          p_payment_id: string
        }
        Returns: string
      }
      shop_business_date: { Args: { p_shop_id: string }; Returns: string }
      shop_reset_archive: { Args: { p_tenant: string }; Returns: Json }
      shop_reset_assert_owner: { Args: never; Returns: string }
      shop_reset_counts: { Args: { p_tenant: string }; Returns: Json }
      shop_reset_due_tenants: { Args: never; Returns: string[] }
      shop_reset_fresh_password: { Args: never; Returns: boolean }
      shop_reset_gone_tenants: { Args: { p_ids: string[] }; Returns: string[] }
      shop_reset_lock: { Args: { p_tenant: string }; Returns: undefined }
      shop_reset_move_members: {
        Args: {
          p_from: string
          p_members: Json
          p_shop_map: Json
          p_to: string
        }
        Returns: undefined
      }
      shop_reset_preflight: { Args: never; Returns: Json }
      sp_gst_extra_tax: {
        Args: { p_net: number; p_rate_bp: number }
        Returns: number
      }
      sp_list_price: {
        Args: {
          p_item: string
          p_kind: string
          p_level: number
          p_shop: string
          p_tenant: string
        }
        Returns: number
      }
      sp_sync_post_sale: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_credit_override: boolean
          p_customer_id: string
          p_device_id: string
          p_discount_paise: number
          p_expected_total_paise: number
          p_extra_charges_paise: number
          p_invoice_type: string
          p_lines: Json
          p_notes: string
          p_payments: Json
          p_schema_version: number
          p_shop_id: string
        }
        Returns: Json
      }
      sp_sync_post_sale_at: {
        Args: {
          p_business_date: string
          p_client_id: string
          p_credit_override: boolean
          p_customer_id: string
          p_device_id: string
          p_discount_paise: number
          p_expected_total_paise: number
          p_extra_charges_paise: number
          p_invoice_type: string
          p_lines: Json
          p_made_at: number
          p_notes: string
          p_payments: Json
          p_schema_version: number
          p_shop_id: string
        }
        Returns: Json
      }
      start_bill_reading: { Args: { p_shop_id: string }; Returns: Json }
      start_purchase_draft_review: {
        Args: { p_draft_id: string }
        Returns: number
      }
      stock_loss_net: {
        Args: { p_from: string; p_rows: Json; p_to: string }
        Returns: {
          item_id: string
          not_lost: number
          paise: number
          qty: number
          unknown_qty: number
        }[]
      }
      storefront_public_shop: {
        Args: { p_slug: string }
        Returns: {
          banner_text: string | null
          client_id: string
          closed_message: string | null
          created_at: string
          created_by: string
          deleted_at: number | null
          delivery_enabled: boolean
          delivery_fee_paise: number
          delivery_note: string | null
          delivery_slots: Json
          display_name: string
          enabled: boolean
          free_delivery_above_paise: number | null
          id: string
          licence_line: string | null
          map_url: string | null
          max_lines: number
          min_delivery_paise: number | null
          min_order_paise: number
          order_hours: string | null
          pickup_enabled: boolean
          pickup_note: string | null
          public_contact: string | null
          reservation_minutes: number
          shop_address: string | null
          shop_id: string
          shop_open: boolean
          slug: string
          tenant_id: string
          updated_at: number
          upi_id: string | null
          upi_name: string | null
        }
        SetofOptions: {
          from: "*"
          to: "storefront_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      storefront_retail_price: {
        Args: {
          p_item: string
          p_level: number
          p_shop: string
          p_tenant: string
        }
        Returns: number
      }
      update_item: {
        Args: {
          p_changes: Json
          p_client_id?: string
          p_item_id: string
          p_new_id?: string
          p_relabel?: boolean
        }
        Returns: Json
      }
      update_shop_contact: {
        Args: { p_footer: string; p_phone: string; p_shop_id: string }
        Returns: undefined
      }
      update_shop_settings: {
        Args: {
          p_address: string
          p_allow_negative_stock: boolean
          p_fiscal_year_start_month: number
          p_gstin: string
          p_invoice_prefix: string
          p_name: string
          p_printer_width: string
          p_shop_id: string
          p_timezone: string
        }
        Returns: undefined
      }
      verify_price_flag: {
        Args: {
          p_client_id: string
          p_flag_id: string
          p_save_as_price: boolean
        }
        Returns: undefined
      }
      void_account_opening: {
        Args: { p_opening_id: string; p_reason: string }
        Returns: string
      }
      void_expense: { Args: { p_expense_id: string }; Returns: undefined }
      void_opening_settlement: {
        Args: { p_reason: string; p_settlement_id: string }
        Returns: string
      }
      void_paid_purchase: {
        Args: { p_client_id: string; p_purchase_id: string; p_reason: string }
        Returns: Json
      }
      void_payment: { Args: { p_payment_id: string }; Returns: string }
      void_purchase: {
        Args: { p_client_id: string; p_purchase_id: string }
        Returns: string
      }
      void_purchase_if_unchanged: {
        Args: {
          p_base_version: string
          p_client_id: string
          p_purchase_id: string
          p_reason: string
        }
        Returns: Json
      }
      void_return: {
        Args: {
          p_client_id: string
          p_return_id: string
          p_return_type: string
        }
        Returns: string
      }
      void_sale: {
        Args: { p_client_id: string; p_sale_id: string }
        Returns: string
      }
      void_supplier_payment: {
        Args: { p_client_id: string; p_payment_id: string; p_reason: string }
        Returns: string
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

