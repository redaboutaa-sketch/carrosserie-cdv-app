export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      case_claims: {
        Row: {
          case_id: string
          data: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          case_id?: string
          data?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          case_id?: string
          data?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      data_exceptions: {
        Row: {
          case_id: string
          created_at: string
          created_by: string
          id: string
          proof_path: string
          reason: string
          revoked_at: string | null
          revoked_by: string | null
          rule: string
        }
        Insert: {
          case_id: string
          created_at: string
          created_by: string
          id: string
          proof_path: string
          reason: string
          revoked_at: string | null
          revoked_by: string | null
          rule: string
        }
        Update: {
          case_id?: string
          created_at?: string
          created_by?: string
          id?: string
          proof_path?: string
          reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          rule?: string
        }
        Relationships: []
      }
      data_rules: {
        Row: {
          code: string
          condition: string
          derogable: boolean
          dimension: string
          entity: string
          field: string
          gate: number
          label: string
          message: string
          position: number
        }
        Insert: {
          code: string
          condition: string
          derogable: boolean
          dimension: string
          entity: string
          field: string
          gate: number
          label: string
          message: string
          position: number
        }
        Update: {
          code?: string
          condition?: string
          derogable?: boolean
          dimension?: string
          entity?: string
          field?: string
          gate?: number
          label?: string
          message?: string
          position?: number
        }
        Relationships: []
      }
      absences: {
        Row: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          kind: string
          note: string
          person_id: string
          start_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          end_date: string
          id?: string
          kind?: string
          note?: string
          person_id: string
          start_date: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_date?: string
          id?: string
          kind?: string
          note?: string
          person_id?: string
          start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "absences_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      assignment_log: {
        Row: {
          actor_id: string | null
          added: boolean
          case_id: string
          created_at: string
          id: number
          part: string
          person_id: string | null
          task_id: string | null
          task_title: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          added: boolean
          case_id: string
          created_at?: string
          id?: never
          part: string
          person_id?: string | null
          task_id?: string | null
          task_title?: string
        }
        Update: {
          actor_id?: string | null
          added?: boolean
          case_id?: string
          created_at?: string
          id?: never
          part?: string
          person_id?: string | null
          task_id?: string | null
          task_title?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignment_log_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_log_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_log_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_confirmations: {
        Row: {
          actor_id: string | null
          case_id: string
          created_at: string
          customer_due: number
          id: string
          reason: string
          uninvoiced: number
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          case_id: string
          created_at?: string
          customer_due: number
          id?: string
          reason: string
          uninvoiced: number
        }
        Update: {
          actor_id?: string | null
          case_id?: string
          created_at?: string
          customer_due?: number
          id?: string
          reason?: string
          uninvoiced?: number
        }
        Relationships: [
          {
            foreignKeyName: "billing_confirmations_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      case_authorizations: {
        Row: {
          actor_id: string | null
          case_id: string
          collected_by: string
          created_at: string
          id: string
          method: string
          notes: string
          obtained_at: string
          proof_path: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          case_id: string
          collected_by: string
          created_at?: string
          id?: string
          method: string
          notes?: string
          obtained_at: string
          proof_path?: string
        }
        Update: {
          actor_id?: string | null
          case_id?: string
          collected_by?: string
          created_at?: string
          id?: string
          method?: string
          notes?: string
          obtained_at?: string
          proof_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_authorizations_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_authorizations_collected_by_fkey"
            columns: ["collected_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      case_members: {
        Row: {
          added_at: string
          added_by: string | null
          case_id: string
          person_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          case_id: string
          person_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          case_id?: string
          person_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_members_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_members_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cases: {
        Row: {
          care_mode: string
          care_note: string
          customer_id: string | null
          damage: string
          quality_grace: boolean
          brand: string
          client_name: string
          closed_at: string | null
          closed_by: string | null
          closing_note: string
          created_at: string
          entry_date: string
          estimate_at: string | null
          expected_return_date: string | null
          id: string
          manager_id: string | null
          mileage: number
          model: string
          notes: string
          number: number
          phone: string
          plate: string
          priority: string
          quality_checked_at: string | null
          quality_checked_by: string | null
          quality_notes: string
          quote_method: string | null
          quote_reference: string
          quote_validated_at: string | null
          quote_validated_by: string | null
          ready_email_attempt_id: string | null
          ready_email_attempted_at: string | null
          ready_email_error: string
          ready_email_provider_id: string
          ready_email_recipient: string
          ready_email_sent_at: string | null
          ready_email_status: string
          reason: string
          received_at: string | null
          received_by: string | null
          reception_at: string | null
          reception_confirmed_at: string | null
          reception_inspection_id: string | null
          reception_origin: string
          reception_quote_id: string | null
          reception_waived_at: string | null
          reception_waived_by: string | null
          reception_waiver_reason: string
          return_override_at: string | null
          return_override_by: string | null
          return_override_reason: string
          returned_at: string | null
          sent_to_workshop_at: string | null
          sent_to_workshop_by: string | null
          vehicle_id: string | null
          case_status: string | null
          quote_state: string | null
        }
        ComputedFields: "case_status" | "quote_state"
        Insert: {
          care_mode?: string
          care_note?: string
          customer_id?: string | null
          damage?: string
          quality_grace?: boolean
          brand: string
          client_name: string
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string
          created_at?: string
          entry_date?: string
          estimate_at?: string | null
          expected_return_date?: string | null
          id?: string
          manager_id?: string | null
          mileage?: number
          model: string
          notes?: string
          number?: number
          phone?: string
          plate: string
          priority?: string
          quality_checked_at?: string | null
          quality_checked_by?: string | null
          quality_notes?: string
          quote_method?: string | null
          quote_reference?: string
          quote_validated_at?: string | null
          quote_validated_by?: string | null
          ready_email_attempt_id?: string | null
          ready_email_attempted_at?: string | null
          ready_email_error?: string
          ready_email_provider_id?: string
          ready_email_recipient?: string
          ready_email_sent_at?: string | null
          ready_email_status?: string
          reason?: string
          received_at?: string | null
          received_by?: string | null
          reception_at?: string | null
          reception_confirmed_at?: string | null
          reception_inspection_id?: string | null
          reception_origin?: string
          reception_quote_id?: string | null
          reception_waived_at?: string | null
          reception_waived_by?: string | null
          reception_waiver_reason?: string
          return_override_at?: string | null
          return_override_by?: string | null
          return_override_reason?: string
          returned_at?: string | null
          sent_to_workshop_at?: string | null
          sent_to_workshop_by?: string | null
          vehicle_id?: string | null
        }
        Update: {
          care_mode?: string
          care_note?: string
          customer_id?: string | null
          damage?: string
          quality_grace?: boolean
          brand?: string
          client_name?: string
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string
          created_at?: string
          entry_date?: string
          estimate_at?: string | null
          expected_return_date?: string | null
          id?: string
          manager_id?: string | null
          mileage?: number
          model?: string
          notes?: string
          number?: number
          phone?: string
          plate?: string
          priority?: string
          quality_checked_at?: string | null
          quality_checked_by?: string | null
          quality_notes?: string
          quote_method?: string | null
          quote_reference?: string
          quote_validated_at?: string | null
          quote_validated_by?: string | null
          ready_email_attempt_id?: string | null
          ready_email_attempted_at?: string | null
          ready_email_error?: string
          ready_email_provider_id?: string
          ready_email_recipient?: string
          ready_email_sent_at?: string | null
          ready_email_status?: string
          reason?: string
          received_at?: string | null
          received_by?: string | null
          reception_at?: string | null
          reception_confirmed_at?: string | null
          reception_inspection_id?: string | null
          reception_origin?: string
          reception_quote_id?: string | null
          reception_waived_at?: string | null
          reception_waived_by?: string | null
          reception_waiver_reason?: string
          return_override_at?: string | null
          return_override_by?: string | null
          return_override_reason?: string
          returned_at?: string | null
          sent_to_workshop_at?: string | null
          sent_to_workshop_by?: string | null
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cases_manager_id_fkey"
            columns: ["manager_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_reception_inspection_id_fkey"
            columns: ["reception_inspection_id"]
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_reception_quote_id_fkey"
            columns: ["reception_quote_id"]
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_vehicle_id_fkey"
            columns: ["vehicle_id"]
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_settings: {
        Row: {
          address: string
          break_end: string | null
          break_start: string | null
          capital: string
          company_name: string
          id: number
          insurance: string
          legal_form: string
          opening_end: string
          opening_start: string
          siret: string
          updated_at: string
          updated_by: string | null
          vat_number: string
          workstations: string[]
        }
        ComputedFields: never
        Insert: {
          address?: string
          break_end?: string | null
          break_start?: string | null
          capital?: string
          company_name?: string
          id?: number
          insurance?: string
          legal_form?: string
          opening_end?: string
          opening_start?: string
          siret?: string
          updated_at?: string
          updated_by?: string | null
          vat_number?: string
          workstations?: string[]
        }
        Update: {
          address?: string
          break_end?: string | null
          break_start?: string | null
          capital?: string
          company_name?: string
          id?: number
          insurance?: string
          legal_form?: string
          opening_end?: string
          opening_start?: string
          siret?: string
          updated_at?: string
          updated_by?: string | null
          vat_number?: string
          workstations?: string[]
        }
        Relationships: []
      }
      customers: {
        Row: {
          address_extra: string
          billing_address: Json | null
          country: string
          email_rejected_at: string | null
          first_name: string
          last_name: string
          merged_into: string | null
          phone_e164: string | null
          vat_number: string
          address: string
          city: string
          company: string
          created_at: string
          email: string
          id: string
          kind: string
          name: string
          notes: string
          phone: string
          postal_code: string
          siret: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_extra?: string
          billing_address?: Json | null
          country?: string
          email_rejected_at?: string | null
          first_name?: string
          last_name?: string
          merged_into?: string | null
          phone_e164?: string | null
          vat_number?: string
          address?: string
          city?: string
          company?: string
          created_at?: string
          email?: string
          id?: string
          kind?: string
          name: string
          notes?: string
          phone?: string
          postal_code?: string
          siret?: string
          updated_at?: string
        }
        Update: {
          address_extra?: string
          billing_address?: Json | null
          country?: string
          email_rejected_at?: string | null
          first_name?: string
          last_name?: string
          merged_into?: string | null
          phone_e164?: string | null
          vat_number?: string
          address?: string
          city?: string
          company?: string
          created_at?: string
          email?: string
          id?: string
          kind?: string
          name?: string
          notes?: string
          phone?: string
          postal_code?: string
          siret?: string
          updated_at?: string
        }
        Relationships: []
      }
      events: {
        Row: {
          actor_id: string | null
          case_id: string
          created_at: string
          id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          case_id: string
          created_at?: string
          id?: string
          title: string
        }
        Update: {
          actor_id?: string | null
          case_id?: string
          created_at?: string
          id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      expertise_reports: {
        Row: {
          case_id: string
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          file_name: string
          file_path: string
          id: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          created_by?: string | null
          data: NonNullable<Json>
          file_name?: string
          file_path?: string
          id?: string
          kind: string
        }
        Update: {
          case_id?: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          file_name?: string
          file_path?: string
          id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "expertise_reports_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      fixed_costs: {
        Row: {
          created_at: string
          created_by: string | null
          end_month: string | null
          id: string
          label: string
          monthly_amount: number
          start_month: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          end_month?: string | null
          id?: string
          label: string
          monthly_amount: number
          start_month: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_month?: string | null
          id?: string
          label?: string
          monthly_amount?: number
          start_month?: string
        }
        Relationships: []
      }
      inspection_checklist: {
        Row: {
          active: boolean
          id: string
          label: string
          phase: string
          position: number
          scope: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          id?: string
          label: string
          phase?: string
          position?: number
          scope?: string
        }
        Update: {
          active?: boolean
          id?: string
          label?: string
          phase?: string
          position?: number
          scope?: string
        }
        Relationships: []
      }
      inspection_emails: {
        Row: {
          created_at: string
          created_by: string
          error: string
          id: string
          inspection_id: string
          provider_id: string
          recipient: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          error?: string
          id?: string
          inspection_id: string
          provider_id?: string
          recipient: string
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          error?: string
          id?: string
          inspection_id?: string
          provider_id?: string
          recipient?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_emails_inspection_id_fkey"
            columns: ["inspection_id"]
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_events: {
        Row: {
          action: string
          actor_id: string | null
          case_id: string
          created_at: string
          detail: string
          id: number
          inspection_id: string
          kind: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          case_id: string
          created_at?: string
          detail?: string
          id?: never
          inspection_id: string
          kind: string
          version: number
        }
        Update: {
          action?: string
          actor_id?: string | null
          case_id?: string
          created_at?: string
          detail?: string
          id?: never
          inspection_id?: string
          kind?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "inspection_events_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_photos: {
        Row: {
          created_by: string | null
          damage_id: string | null
          id: string
          inspection_id: string
          path: string
          slot: string
          taken_at: string
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          damage_id?: string | null
          id?: string
          inspection_id: string
          path: string
          slot: string
          taken_at?: string
        }
        Update: {
          created_by?: string | null
          damage_id?: string | null
          id?: string
          inspection_id?: string
          path?: string
          slot?: string
          taken_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_photos_inspection_id_fkey"
            columns: ["inspection_id"]
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_signatures: {
        Row: {
          actor_id: string
          consent_text: string
          id: string
          image: string
          inspection_id: string
          name: string
          party: string
          provider: string
          provider_reference: string
          quality: string
          signed_at: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          consent_text: string
          id?: string
          image: string
          inspection_id: string
          name: string
          party: string
          provider?: string
          provider_reference?: string
          quality?: string
          signed_at: string
        }
        Update: {
          actor_id?: string
          consent_text?: string
          id?: string
          image?: string
          inspection_id?: string
          name?: string
          party?: string
          provider?: string
          provider_reference?: string
          quality?: string
          signed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_signatures_inspection_id_fkey"
            columns: ["inspection_id"]
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      inspections: {
        Row: {
          case_id: string
          content_sha256: string | null
          correction_reason: string
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          id: string
          kind: string
          pdf_path: string | null
          pdf_sha256: string | null
          pdf_size: number | null
          previous_id: string | null
          reception_id: string | null
          revision: number
          signed_at: string | null
          snapshot: Json | null
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          case_id: string
          content_sha256?: string | null
          correction_reason?: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          id?: string
          kind: string
          pdf_path?: string | null
          pdf_sha256?: string | null
          pdf_size?: number | null
          previous_id?: string | null
          reception_id?: string | null
          revision?: number
          signed_at?: string | null
          snapshot?: Json | null
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          case_id?: string
          content_sha256?: string | null
          correction_reason?: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          id?: string
          kind?: string
          pdf_path?: string | null
          pdf_sha256?: string | null
          pdf_size?: number | null
          previous_id?: string | null
          reception_id?: string | null
          revision?: number
          signed_at?: string | null
          snapshot?: Json | null
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "inspections_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_previous_id_fkey"
            columns: ["previous_id"]
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_reception_id_fkey"
            columns: ["reception_id"]
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_drafts: {
        Row: {
          case_id: string
          created_at: string
          created_by: string | null
          customer_address: string
          customer_email: string
          customer_name: string
          id: string
          insurance: NonNullable<Json>
          lines: NonNullable<Json>
          mileage: number | null
          quote_id: string | null
          template: string
          updated_at: string
          updated_by: string | null
          vat_rate: number
          vehicle: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          created_by?: string | null
          customer_address?: string
          customer_email?: string
          customer_name: string
          id?: string
          insurance?: NonNullable<Json>
          lines: NonNullable<Json>
          mileage?: number | null
          quote_id?: string | null
          template?: string
          updated_at?: string
          updated_by?: string | null
          vat_rate?: number
          vehicle?: string
        }
        Update: {
          case_id?: string
          created_at?: string
          created_by?: string | null
          customer_address?: string
          customer_email?: string
          customer_name?: string
          id?: string
          insurance?: NonNullable<Json>
          lines?: NonNullable<Json>
          mileage?: number | null
          quote_id?: string | null
          template?: string
          updated_at?: string
          updated_by?: string | null
          vat_rate?: number
          vehicle?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_drafts_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_drafts_quote_id_fkey"
            columns: ["quote_id"]
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          invoice_id: string
          method: string
          note: string
          paid_on: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id: string
          method: string
          note?: string
          paid_on: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id?: string
          method?: string
          note?: string
          paid_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          case_id: string
          customer_address: string
          customer_email: string
          customer_name: string
          id: string
          insurance: NonNullable<Json>
          issued_at: string
          issued_by: string | null
          issuer: NonNullable<Json>
          lines: NonNullable<Json>
          mileage: number | null
          number: string
          quote_id: string | null
          template: string
          vat_rate: number
          vehicle: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          customer_address?: string
          customer_email?: string
          customer_name: string
          id?: string
          insurance?: NonNullable<Json>
          issued_at?: string
          issued_by?: string | null
          issuer?: NonNullable<Json>
          lines: NonNullable<Json>
          mileage?: number | null
          number?: string
          quote_id?: string | null
          template?: string
          vat_rate: number
          vehicle?: string
        }
        Update: {
          case_id?: string
          customer_address?: string
          customer_email?: string
          customer_name?: string
          id?: string
          insurance?: NonNullable<Json>
          issued_at?: string
          issued_by?: string | null
          issuer?: NonNullable<Json>
          lines?: NonNullable<Json>
          mileage?: number | null
          number?: string
          quote_id?: string | null
          template?: string
          vat_rate?: number
          vehicle?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_quote_id_fkey"
            columns: ["quote_id"]
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_costs: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          hourly_cost: number
          id: string
          person_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from: string
          hourly_cost: number
          id?: string
          person_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          hourly_cost?: number
          id?: string
          person_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_costs_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_reads: {
        Row: {
          notification_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          notification_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_reads_user_id_fkey"
            columns: ["user_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          case_id: string
          created_at: string
          id: string
          kind: string
          read_at: string | null
          recipient_id: string | null
          task_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          id?: string
          kind?: string
          read_at?: string | null
          recipient_id?: string | null
          task_id?: string | null
          title: string
        }
        Update: {
          case_id?: string
          created_at?: string
          id?: string
          kind?: string
          read_at?: string | null
          recipient_id?: string | null
          task_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      objectives: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          metric: string
          period: string
          period_start: string
          target: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          metric: string
          period: string
          period_start: string
          target: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          metric?: string
          period?: string
          period_start?: string
          target?: number
        }
        Relationships: []
      }
      part_price_rules: {
        Row: {
          active: boolean
          audience: string
          category: string
          created_at: string
          created_by: string | null
          effective_from: string
          id: string
          label: string
          method: string
          supplier_id: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          audience?: string
          category?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          label: string
          method: string
          supplier_id?: string | null
          value: number
        }
        Update: {
          active?: boolean
          audience?: string
          category?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          label?: string
          method?: string
          supplier_id?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "part_price_rules_supplier_id_fkey"
            columns: ["supplier_id"]
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      part_requests: {
        Row: {
          aftermarket_reference: string
          blocking: boolean
          comment: string
          created_at: string
          designation: string
          id: string
          oem_reference: string
          part_id: string | null
          photo_path: string
          quantity: number
          requested_by: string
          status: string
          task_id: string
          updated_at: string
          urgent: boolean
          validated_by: string | null
        }
        ComputedFields: never
        Insert: {
          aftermarket_reference?: string
          blocking?: boolean
          comment?: string
          created_at?: string
          designation: string
          id?: string
          oem_reference?: string
          part_id?: string | null
          photo_path?: string
          quantity: number
          requested_by: string
          status?: string
          task_id: string
          updated_at?: string
          urgent?: boolean
          validated_by?: string | null
        }
        Update: {
          aftermarket_reference?: string
          blocking?: boolean
          comment?: string
          created_at?: string
          designation?: string
          id?: string
          oem_reference?: string
          part_id?: string | null
          photo_path?: string
          quantity?: number
          requested_by?: string
          status?: string
          task_id?: string
          updated_at?: string
          urgent?: boolean
          validated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "part_requests_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "part_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_requests_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "part_stock"
            referencedColumns: ["part_id"]
          },
          {
            foreignKeyName: "part_requests_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_requests_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      parts: {
        Row: {
          active: boolean
          aftermarket_reference: string
          category: string
          coefficient: number
          created_at: string
          created_by: string | null
          delivery_days: number
          id: string
          location: string
          margin_rate: number
          name: string
          oem_reference: string
          purchase_price: number
          sale_method: string
          sale_price: number
          sku: string
          stock_max: number
          stock_min: number
          supplier_id: string | null
          updated_at: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          aftermarket_reference?: string
          category?: string
          coefficient?: number
          created_at?: string
          created_by?: string | null
          delivery_days?: number
          id?: string
          location?: string
          margin_rate?: number
          name: string
          oem_reference?: string
          purchase_price?: number
          sale_method?: string
          sale_price?: number
          sku: string
          stock_max?: number
          stock_min?: number
          supplier_id?: string | null
          updated_at?: string
          vat_rate?: number
        }
        Update: {
          active?: boolean
          aftermarket_reference?: string
          category?: string
          coefficient?: number
          created_at?: string
          created_by?: string | null
          delivery_days?: number
          id?: string
          location?: string
          margin_rate?: number
          name?: string
          oem_reference?: string
          purchase_price?: number
          sale_method?: string
          sale_price?: number
          sku?: string
          stock_max?: number
          stock_min?: number
          supplier_id?: string | null
          updated_at?: string
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "parts_supplier_id_fkey"
            columns: ["supplier_id"]
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string
          id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
        }
        Relationships: []
      }
      purchase_order_lines: {
        Row: {
          actual_unit_price: number | null
          conforming: boolean
          created_at: string
          delivery_note_path: string
          description: string
          discount_rate: number
          id: string
          invoice_path: string
          order_id: string
          part_id: string
          quantity: number
          quantity_checked: boolean
          received_quantity: number
          reference: string
          reference_checked: boolean
          request_id: string | null
          returned_quantity: number
          sale_price: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          actual_unit_price?: number | null
          conforming?: boolean
          created_at?: string
          delivery_note_path?: string
          description: string
          discount_rate?: number
          id?: string
          invoice_path?: string
          order_id: string
          part_id: string
          quantity: number
          quantity_checked?: boolean
          received_quantity?: number
          reference?: string
          reference_checked?: boolean
          request_id?: string | null
          returned_quantity?: number
          sale_price: number
          unit_price: number
        }
        Update: {
          actual_unit_price?: number | null
          conforming?: boolean
          created_at?: string
          delivery_note_path?: string
          description?: string
          discount_rate?: number
          id?: string
          invoice_path?: string
          order_id?: string
          part_id?: string
          quantity?: number
          quantity_checked?: boolean
          received_quantity?: number
          reference?: string
          reference_checked?: boolean
          request_id?: string | null
          returned_quantity?: number
          sale_price?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_lines_order_id_fkey"
            columns: ["order_id"]
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "part_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "part_stock"
            referencedColumns: ["part_id"]
          },
          {
            foreignKeyName: "purchase_order_lines_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_request_id_fkey"
            columns: ["request_id"]
            referencedRelation: "part_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          created_at: string
          created_by: string | null
          delivery_fee: number
          expected_date: string | null
          id: string
          notes: string
          number: string
          ordered_at: string | null
          status: string
          supplier_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delivery_fee?: number
          expected_date?: string | null
          id?: string
          notes?: string
          number: string
          ordered_at?: string | null
          status?: string
          supplier_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delivery_fee?: number
          expected_date?: string | null
          id?: string
          notes?: string
          number?: string
          ordered_at?: string | null
          status?: string
          supplier_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      quality_checks: {
        Row: {
          actor_id: string | null
          case_id: string
          checks: NonNullable<Json>
          conforming: boolean
          created_at: string
          files: string[]
          id: string
          notes: string
          participated: boolean
          participation_reason: string
          task_ids: string[]
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          case_id: string
          checks?: NonNullable<Json>
          conforming: boolean
          created_at?: string
          files?: string[]
          id?: string
          notes?: string
          participated?: boolean
          participation_reason?: string
          task_ids?: string[]
        }
        Update: {
          actor_id?: string | null
          case_id?: string
          checks?: NonNullable<Json>
          conforming?: boolean
          created_at?: string
          files?: string[]
          id?: string
          notes?: string
          participated?: boolean
          participation_reason?: string
          task_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "quality_checks_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_policies: {
        Row: {
          basis: string
          kind: string
          label: string
          validated_at: string | null
          validated_by: string | null
          years: number
        }
        ComputedFields: never
        Insert: {
          basis?: string
          kind: string
          label: string
          validated_at?: string | null
          validated_by?: string | null
          years: number
        }
        Update: {
          basis?: string
          kind?: string
          label?: string
          validated_at?: string | null
          validated_by?: string | null
          years?: number
        }
        Relationships: []
      }
      legal_holds: {
        Row: {
          case_id: string
          created_at: string
          created_by: string
          id: string
          reason: string
          released_at: string | null
          released_by: string | null
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          created_by: string
          id?: string
          reason: string
          released_at?: string | null
          released_by?: string | null
        }
        Update: {
          case_id?: string
          created_at?: string
          created_by?: string
          id?: string
          reason?: string
          released_at?: string | null
          released_by?: string | null
        }
        Relationships: []
      }
      quotes: {
        Row: {
          accepted_amount: number | null
          accepted_at: string | null
          accepted_by: string | null
          accepted_method: string | null
          accepted_name: string
          accepted_proof_path: string
          accepted_recorded_at: string | null
          case_id: string
          closed_at: string | null
          closed_by: string | null
          closed_reason: string
          created_at: string
          created_by: string | null
          customer_address: string
          customer_email: string
          customer_name: string
          expiry_notified: boolean
          external_reference: string
          final_path: string
          final_sha256: string
          final_slot: Json | null
          finalized_at: string | null
          finalized_by: string | null
          id: string
          insurance: NonNullable<Json>
          kind: string
          lines: NonNullable<Json>
          number: string
          previous_id: string | null
          quote_valid_until: string | null
          send_attempt_id: string | null
          send_attempted_at: string | null
          send_error: string
          send_origin: string
          send_provider_id: string
          send_status: string
          sent_at: string | null
          sent_by: string | null
          signature_state: string | null
          status: string
          template: string
          vat_rate: number
          vehicle: string
          version: number
        }
        ComputedFields: "quote_valid_until" | "signature_state"
        Insert: {
          accepted_amount?: number | null
          accepted_at?: string | null
          accepted_by?: string | null
          accepted_method?: string | null
          accepted_name?: string
          accepted_proof_path?: string
          accepted_recorded_at?: string | null
          case_id: string
          closed_at?: string | null
          closed_by?: string | null
          closed_reason?: string
          created_at?: string
          created_by?: string | null
          customer_address?: string
          customer_email?: string
          customer_name: string
          expiry_notified?: boolean
          external_reference?: string
          final_path?: string
          final_sha256?: string
          final_slot?: Json | null
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          insurance?: NonNullable<Json>
          kind?: string
          lines?: NonNullable<Json>
          number?: string
          previous_id?: string | null
          send_attempt_id?: string | null
          send_attempted_at?: string | null
          send_error?: string
          send_origin?: string
          send_provider_id?: string
          send_status?: string
          sent_at?: string | null
          sent_by?: string | null
          status?: string
          template?: string
          vat_rate?: number
          vehicle?: string
          version?: number
        }
        Update: {
          accepted_amount?: number | null
          accepted_at?: string | null
          accepted_by?: string | null
          accepted_method?: string | null
          accepted_name?: string
          accepted_proof_path?: string
          accepted_recorded_at?: string | null
          case_id?: string
          closed_at?: string | null
          closed_by?: string | null
          closed_reason?: string
          created_at?: string
          created_by?: string | null
          customer_address?: string
          customer_email?: string
          customer_name?: string
          expiry_notified?: boolean
          external_reference?: string
          final_path?: string
          final_sha256?: string
          final_slot?: Json | null
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          insurance?: NonNullable<Json>
          kind?: string
          lines?: NonNullable<Json>
          number?: string
          previous_id?: string | null
          send_attempt_id?: string | null
          send_attempted_at?: string | null
          send_error?: string
          send_origin?: string
          send_provider_id?: string
          send_status?: string
          sent_at?: string | null
          sent_by?: string | null
          status?: string
          template?: string
          vat_rate?: number
          vehicle?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "quotes_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_previous_id_fkey"
            columns: ["previous_id"]
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      registry_events: {
        Row: {
          changes: Json | null
          actor_id: string | null
          created_at: string
          customer_id: string | null
          id: string
          title: string
          vehicle_id: string | null
        }
        ComputedFields: never
        Insert: {
          changes?: Json | null
          actor_id?: string | null
          created_at?: string
          customer_id?: string | null
          id?: string
          title: string
          vehicle_id?: string | null
        }
        Update: {
          changes?: Json | null
          actor_id?: string | null
          created_at?: string
          customer_id?: string | null
          id?: string
          title?: string
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "registry_events_customer_id_fkey"
            columns: ["customer_id"]
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registry_events_vehicle_id_fkey"
            columns: ["vehicle_id"]
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      role_changes: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          new_role: string
          note: string
          old_role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_role?: string
          note?: string
          old_role?: string
          user_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_role?: string
          note?: string
          old_role?: string
          user_id?: string
        }
        Relationships: []
      }
      signature_events: {
        Row: {
          actor_id: string | null
          created_at: string
          dedupe_key: string | null
          id: number
          request_id: string | null
          source: string
          title: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: number
          request_id?: string | null
          source: string
          title: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: number
          request_id?: string | null
          source?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "signature_events_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "signature_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      signature_requests: {
        Row: {
          accepted_at: string | null
          amount: number
          audit_path: string | null
          audit_sha256: string | null
          case_id: string
          certificate_path: string | null
          certificate_sha256: string | null
          copy_sent_at: string | null
          created_at: string
          created_by: string
          envelope_id: string | null
          envelope_item_id: string | null
          error: string
          expires_at: string | null
          id: string
          opened_at: string | null
          original_path: string | null
          original_sha256: string | null
          quote_id: string
          quote_number: string
          quote_version: number
          recipient_id: number | null
          refusal_reason: string
          reminded_at: string | null
          sent_at: string | null
          signed_at: string | null
          signed_path: string | null
          signed_sha256: string | null
          signer_email: string
          signer_name: string
          status: string
          synced_at: string | null
          verified_at: string | null
        }
        Insert: {
          accepted_at?: string | null
          amount: number
          audit_path?: string | null
          audit_sha256?: string | null
          case_id: string
          certificate_path?: string | null
          certificate_sha256?: string | null
          copy_sent_at?: string | null
          created_at?: string
          created_by: string
          envelope_id?: string | null
          envelope_item_id?: string | null
          error?: string
          expires_at?: string | null
          id?: string
          opened_at?: string | null
          original_path?: string | null
          original_sha256?: string | null
          quote_id: string
          quote_number: string
          quote_version: number
          recipient_id?: number | null
          refusal_reason?: string
          reminded_at?: string | null
          sent_at?: string | null
          signed_at?: string | null
          signed_path?: string | null
          signed_sha256?: string | null
          signer_email: string
          signer_name: string
          status?: string
          synced_at?: string | null
          verified_at?: string | null
        }
        Update: {
          accepted_at?: string | null
          amount?: number
          audit_path?: string | null
          audit_sha256?: string | null
          case_id?: string
          certificate_path?: string | null
          certificate_sha256?: string | null
          copy_sent_at?: string | null
          created_at?: string
          created_by?: string
          envelope_id?: string | null
          envelope_item_id?: string | null
          error?: string
          expires_at?: string | null
          id?: string
          opened_at?: string | null
          original_path?: string | null
          original_sha256?: string | null
          quote_id?: string
          quote_number?: string
          quote_version?: number
          recipient_id?: number | null
          refusal_reason?: string
          reminded_at?: string | null
          sent_at?: string | null
          signed_at?: string | null
          signed_path?: string | null
          signed_sha256?: string | null
          signer_email?: string
          signer_name?: string
          status?: string
          synced_at?: string | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signature_requests_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signature_requests_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      service_rates: {
        Row: {
          active: boolean
          audience: string
          category: string
          created_at: string
          created_by: string | null
          effective_from: string
          id: string
          label: string
          price: number
          pricing: string
          service_key: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          audience?: string
          category?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          label: string
          price: number
          pricing?: string
          service_key: string
          vat_rate?: number
        }
        Update: {
          active?: boolean
          audience?: string
          category?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          label?: string
          price?: number
          pricing?: string
          service_key?: string
          vat_rate?: number
        }
        Relationships: []
      }
      sms_logs: {
        Row: {
          automatic: boolean
          body: string
          case_id: string
          created_at: string
          id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          automatic?: boolean
          body: string
          case_id: string
          created_at?: string
          id?: string
          status: string
        }
        Update: {
          automatic?: boolean
          body?: string
          case_id?: string
          created_at?: string
          id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_logs_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_skills: {
        Row: {
          person_id: string
          skills: string[]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          person_id: string
          skills?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          person_id?: string
          skills?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_skills_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          actor_id: string | null
          case_id: string | null
          created_at: string
          id: string
          kind: string
          note: string
          operation_key: string | null
          order_line_id: string | null
          part_id: string
          quantity: number
          request_id: string | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          case_id?: string | null
          created_at?: string
          id?: string
          kind: string
          note?: string
          operation_key?: string | null
          order_line_id?: string | null
          part_id: string
          quantity: number
          request_id?: string | null
          unit_price?: number
        }
        Update: {
          actor_id?: string | null
          case_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          note?: string
          operation_key?: string | null
          order_line_id?: string | null
          part_id?: string
          quantity?: number
          request_id?: string | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_order_line_id_fkey"
            columns: ["order_line_id"]
            referencedRelation: "purchase_order_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "part_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "part_stock"
            referencedColumns: ["part_id"]
          },
          {
            foreignKeyName: "stock_movements_part_id_fkey"
            columns: ["part_id"]
            referencedRelation: "parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_request_id_fkey"
            columns: ["request_id"]
            referencedRelation: "part_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          active: boolean
          address: string
          contact_name: string
          created_at: string
          created_by: string | null
          delivery_terms: string
          email: string
          id: string
          name: string
          notes: string
          payment_terms: string
          phone: string
          pricing_terms: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string
          contact_name?: string
          created_at?: string
          created_by?: string | null
          delivery_terms?: string
          email?: string
          id?: string
          name: string
          notes?: string
          payment_terms?: string
          phone?: string
          pricing_terms?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string
          contact_name?: string
          created_at?: string
          created_by?: string | null
          delivery_terms?: string
          email?: string
          id?: string
          name?: string
          notes?: string
          payment_terms?: string
          phone?: string
          pricing_terms?: string
          updated_at?: string
        }
        Relationships: []
      }
      task_categories: {
        Row: {
          active: boolean
          before_quote: boolean
          id: string
          name: string
          position: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          before_quote?: boolean
          id?: string
          name: string
          position?: number
        }
        Update: {
          active?: boolean
          before_quote?: boolean
          id?: string
          name?: string
          position?: number
        }
        Relationships: []
      }
      task_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          files: string[]
          id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body?: string
          created_at?: string
          files?: string[]
          id?: string
          task_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          files?: string[]
          id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_comments_author_id_fkey"
            columns: ["author_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_comments_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_dependencies: {
        Row: {
          depends_on: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          depends_on: string
          task_id: string
        }
        Update: {
          depends_on?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_dependencies_depends_on_fkey"
            columns: ["depends_on"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_dependencies_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_members: {
        Row: {
          added_at: string
          added_by: string | null
          person_id: string
          task_id: string
          timer_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          person_id: string
          task_id: string
          timer_started_at?: string | null
        }
        Update: {
          added_at?: string
          added_by?: string | null
          person_id?: string
          task_id?: string
          timer_started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_members_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_members_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_quote_lines: {
        Row: {
          created_at: string
          created_by: string | null
          line: number
          quote_id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          line: number
          quote_id: string
          task_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          line?: number
          quote_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_quote_lines_quote_id_fkey"
            columns: ["quote_id"]
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_quote_lines_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_time_log: {
        Row: {
          actor_id: string | null
          created_at: string
          id: string
          kind: string
          person_id: string | null
          reason: string
          seconds: number
          started_at: string | null
          task_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          person_id?: string | null
          reason?: string
          seconds: number
          started_at?: string | null
          task_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          person_id?: string | null
          reason?: string
          seconds?: number
          started_at?: string | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_time_log_person_id_fkey"
            columns: ["person_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_time_log_task_id_fkey"
            columns: ["task_id"]
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_id: string | null
          before_quote: boolean
          block_reason: string
          blocked_at: string | null
          case_id: string
          category: string
          created_at: string
          damage_ids: string[]
          delivery_date: string | null
          description: string
          due_date: string | null
          finished_at: string | null
          id: string
          late_notified: boolean
          needs_quote: boolean
          notes: string
          overrun_notified: boolean
          part: string
          planned_minutes: number
          planned_start: string | null
          priority: string
          ready_at: string | null
          status: string
          timer_started_at: string | null
          title: string
          urgent: boolean
          validated_at: string | null
          validated_by: string | null
          worked_seconds: number
          workstation: string
          quote_hold: boolean | null
        }
        ComputedFields: "quote_hold"
        Insert: {
          assignee_id?: string | null
          before_quote?: boolean
          block_reason?: string
          blocked_at?: string | null
          case_id: string
          category: string
          created_at?: string
          damage_ids?: string[]
          delivery_date?: string | null
          description?: string
          due_date?: string | null
          finished_at?: string | null
          id?: string
          late_notified?: boolean
          needs_quote?: boolean
          notes?: string
          overrun_notified?: boolean
          part?: string
          planned_minutes?: number
          planned_start?: string | null
          priority?: string
          ready_at?: string | null
          status?: string
          timer_started_at?: string | null
          title: string
          urgent?: boolean
          validated_at?: string | null
          validated_by?: string | null
          worked_seconds?: number
          workstation?: string
        }
        Update: {
          assignee_id?: string | null
          before_quote?: boolean
          block_reason?: string
          blocked_at?: string | null
          case_id?: string
          category?: string
          created_at?: string
          damage_ids?: string[]
          delivery_date?: string | null
          description?: string
          due_date?: string | null
          finished_at?: string | null
          id?: string
          late_notified?: boolean
          needs_quote?: boolean
          notes?: string
          overrun_notified?: boolean
          part?: string
          planned_minutes?: number
          planned_start?: string | null
          priority?: string
          ready_at?: string | null
          status?: string
          timer_started_at?: string | null
          title?: string
          urgent?: boolean
          validated_at?: string | null
          validated_by?: string | null
          worked_seconds?: number
          workstation?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_case_id_fkey"
            columns: ["case_id"]
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_category_fkey"
            columns: ["category"]
            referencedRelation: "task_categories"
            referencedColumns: ["name"]
          },
        ]
      }
      user_roles: {
        Row: {
          disabled_at: string | null
          disabled_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          disabled_at?: string | null
          disabled_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          disabled_at?: string | null
          disabled_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vehicles: {
        Row: {
          color: string
          energy: string
          paint_code: string
          plate_kind: string
          plate_note: string
          vin_note: string
          brand: string
          created_at: string
          customer_id: string
          engine: string
          first_registration: string | null
          id: string
          mileage: number
          model: string
          notes: string
          plate: string
          plate_key: string | null
          updated_at: string
          vin: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          energy?: string
          paint_code?: string
          plate_kind?: string
          plate_note?: string
          vin_note?: string
          brand: string
          created_at?: string
          customer_id: string
          engine?: string
          first_registration?: string | null
          id?: string
          mileage?: number
          model: string
          notes?: string
          plate: string
          plate_key?: never
          updated_at?: string
          vin?: string
        }
        Update: {
          color?: string
          energy?: string
          paint_code?: string
          plate_kind?: string
          plate_note?: string
          vin_note?: string
          brand?: string
          created_at?: string
          customer_id?: string
          engine?: string
          first_registration?: string | null
          id?: string
          mileage?: number
          model?: string
          notes?: string
          plate?: string
          plate_key?: never
          updated_at?: string
          vin?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicles_customer_id_fkey"
            columns: ["customer_id"]
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      part_catalog: {
        Row: {
          active: boolean | null
          aftermarket_reference: string | null
          available: number | null
          category: string | null
          id: string | null
          location: string | null
          name: string | null
          oem_reference: string | null
          on_hand: number | null
          reserved: number | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      part_stock: {
        Row: {
          available: number | null
          low_stock: boolean | null
          on_hand: number | null
          ordered: number | null
          part_id: string | null
          reserved: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      case_quality: { Args: { p_case: string }; Returns: Json }
      customer_matches: { Args: { p_data: Json; p_id?: string }; Returns: Json }
      grant_exception: { Args: { p_case: string; p_proof?: string; p_reason: string; p_rule: string }; Returns: string }
      merge_customers: { Args: { p_drop: string; p_keep: string; p_reason: string }; Returns: undefined }
      quality_board: { Args: never; Returns: Json }
      record_quality: { Args: never; Returns: Json }
      revoke_exception: { Args: { p_id: string }; Returns: undefined }
      save_case_quality: { Args: { p_case: string; p_data: Json }; Returns: undefined }
      set_email_rejected: { Args: { p_customer: string; p_rejected: boolean }; Returns: undefined }
      add_inspection_photo: {
        Args: {
          p_damage?: string
          p_id: string
          p_path: string
          p_slot: string
        }
        Returns: string
      }
      add_task_comment: {
        Args: { p_body: string; p_files?: string[]; p_task: string }
        Returns: string
      }
      adjust_stock: { Args: { p_data: Json; p_id: string }; Returns: string }
      assert_reception: { Args: { p_case: string }; Returns: string }
      assert_timer_free: {
        Args: { p_person: string; p_task: string }
        Returns: undefined
      }
      assert_work_allowed: {
        Args: { p_case: string; p_category: string }
        Returns: undefined
      }
      assignable_staff: { Args: Record<PropertyKey, never>; Returns: string[] }
      attach_inspection_pdf: {
        Args: {
          p_actor: string
          p_id: string
          p_path: string
          p_sha256: string
          p_size: number
        }
        Returns: boolean
      }
      authorize_early_work: {
        Args: { p_case: string; p_data: Json }
        Returns: string
      }
      authorize_return: {
        Args: { p_case: string; p_reason: string }
        Returns: undefined
      }
      billing_confirmed: { Args: { p_case: string }; Returns: boolean }
      billing_state: { Args: { p_case: string }; Returns: Json }
      can_read_case: { Args: { c: string }; Returns: boolean }
      can_read_reception_photo: { Args: { p_name: string }; Returns: boolean }
      case_action: {
        Args: { p_action: string; p_data?: Json; p_id?: string }
        Returns: string
      }
      case_billing: { Args: { p_case: string }; Returns: Json }
      case_facts: { Args: { p_cases: string[] }; Returns: Json }
      case_part_deliveries: { Args: { p_case: string }; Returns: Json }
      case_reception: { Args: { p_case: string }; Returns: Json }
      case_status: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["cases"]["Row"],
            Database["public"]["Tables"]["cases"]["ComputedFields"]
          >
        }
        Returns: string
      }
      check_inspection: { Args: { p_id: string }; Returns: boolean }
      check_staff_action: {
        Args: {
          p_role?: Database["public"]["Enums"]["app_role"]
          p_user?: string
        }
        Returns: undefined
      }
      claim_inspection_email: {
        Args: { p_id: string; p_recipient: string }
        Returns: string
      }
      cancel_signature: {
        Args: { p_id: string; p_reason: string }
        Returns: string
      }
      claim_signature: {
        Args: { p_amount: number; p_email: string; p_quote: string }
        Returns: Json
      }
      claim_signature_copy: { Args: { p_id: string }; Returns: boolean }
      claim_signature_reminder: { Args: { p_id: string }; Returns: Json }
      signature_accept: { Args: { p_data: Json; p_id: string }; Returns: string }
      signature_counts: { Args: never; Returns: Json }
      signature_pending: { Args: { p_limit?: number }; Returns: string[] }
      signature_prepared: {
        Args: {
          p_envelope: string
          p_id: string
          p_item: string
          p_path: string
          p_sha256: string
        }
        Returns: undefined
      }
      signature_sent: {
        Args: {
          p_expires: string
          p_id: string
          p_note?: string
          p_recipient: number
        }
        Returns: undefined
      }
      signature_sync: {
        Args: { p_at?: string; p_id: string; p_note?: string; p_state: string }
        Returns: string
      }
      signature_webhook: {
        Args: { p_envelope: string; p_event: string; p_key: string }
        Returns: string
      }
      claim_quote_send: { Args: { p_quote: string }; Returns: Json }
      claim_ready_email:
        | { Args: { p_case: string }; Returns: Json }
        | { Args: { p_case: string; p_manual: boolean }; Returns: Json }
      close_case: {
        Args: { p_case: string; p_note?: string }
        Returns: undefined
      }
      company_missing_fields: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      confirm_billing: {
        Args: { p_case: string; p_reason: string }
        Returns: string
      }
      correct_task_time: {
        Args: {
          p_minutes: number
          p_person: string
          p_reason: string
          p_task: string
        }
        Returns: undefined
      }
      create_purchase_order: { Args: { p_data: Json }; Returns: string }
      create_vehicle_case: {
        Args: { p_data: Json; p_vehicle: string }
        Returns: string
      }
      current_quote: {
        Args: { p_case: string }
        Returns: {
          accepted_amount: number | null
          accepted_at: string | null
          accepted_by: string | null
          accepted_method: string | null
          accepted_name: string
          accepted_proof_path: string
          accepted_recorded_at: string | null
          case_id: string
          closed_at: string | null
          closed_by: string | null
          closed_reason: string
          created_at: string
          created_by: string | null
          customer_address: string
          customer_email: string
          customer_name: string
          expiry_notified: boolean
          external_reference: string
          id: string
          insurance: NonNullable<Json>
          kind: string
          lines: NonNullable<Json>
          number: string
          previous_id: string | null
          send_attempt_id: string | null
          send_attempted_at: string | null
          send_error: string
          send_origin: string
          send_provider_id: string
          send_status: string
          sent_at: string | null
          sent_by: string | null
          status: string
          template: string
          vat_rate: number
          vehicle: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "quotes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delete_absence: { Args: { p_id: string }; Returns: undefined }
      delivery_board: { Args: Record<PropertyKey, never>; Returns: Json }
      discard_inspection: { Args: { p_id: string }; Returns: undefined }
      document_ttc: { Args: { p_lines: Json; p_vat: number }; Returns: number }
      draft_inspection: {
        Args: { p_id: string }
        Returns: {
          case_id: string
          content_sha256: string | null
          correction_reason: string
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          id: string
          kind: string
          pdf_path: string | null
          pdf_sha256: string | null
          pdf_size: number | null
          previous_id: string | null
          reception_id: string | null
          revision: number
          signed_at: string | null
          snapshot: Json | null
          status: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "inspections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      drop_extra_task: {
        Args: { p_reason: string; p_task: string }
        Returns: undefined
      }
      edit_case: { Args: { p_data: Json; p_id: string }; Returns: undefined }
      edit_task: { Args: { p_data: Json; p_id: string }; Returns: undefined }
      finish_inspection_email: {
        Args: {
          p_email: string
          p_error?: string
          p_provider_id?: string
          p_status: string
        }
        Returns: undefined
      }
      finish_quote_send: {
        Args: {
          p_attempt: string
          p_error?: string
          p_provider_id?: string
          p_quote: string
          p_status: string
        }
        Returns: undefined
      }
      finish_ready_email: {
        Args: {
          p_attempt: string
          p_case: string
          p_error?: string
          p_provider_id?: string
          p_status: string
        }
        Returns: undefined
      }
      has_role: {
        Args: { r: Database["public"]["Enums"]["app_role"]; u: string }
        Returns: boolean
      }
      inspection_context: { Args: { p_case: string }; Returns: Json }
      inspection_digest: { Args: { p_id: string }; Returns: string }
      invoice_draft_action: {
        Args: { p_action: string; p_data: Json; p_id: string }
        Returns: string
      }
      is_billing: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_draft_photo_path: { Args: { p_name: string }; Returns: boolean }
      is_lead: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_office: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_supervisor: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_task_worker: { Args: { p_task: string }; Returns: boolean }
      is_technician: { Args: { u: string }; Returns: boolean }
      link_case_vehicle: {
        Args: { p_case: string; p_vehicle: string }
        Returns: undefined
      }
      link_part_request: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      list_staff: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          display_name: string
          email: string
          id: string
          invited_at: string
          last_sign_in_at: string
          manageable: boolean
          role: Database["public"]["Enums"]["app_role"]
          status: string
        }[]
      }
      log_inspection: {
        Args: {
          i: Omit<
            Database["public"]["Tables"]["inspections"]["Row"],
            Database["public"]["Tables"]["inspections"]["ComputedFields"]
          >
          p_action: string
          p_actor?: string
          p_detail?: string
        }
        Returns: undefined
      }
      mark_notifications_read: {
        Args: { p_ids?: string[] }
        Returns: undefined
      }
      my_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["app_role"]
      }
      notify_leads: {
        Args: {
          p_case: string
          p_kind: string
          p_task: string
          p_title: string
        }
        Returns: undefined
      }
      notify_people: {
        Args: {
          p_case: string
          p_kind: string
          p_people: string[]
          p_task: string
          p_title: string
        }
        Returns: undefined
      }
      part_request_action: {
        Args: { p_action: string; p_data: Json; p_id: string }
        Returns: string
      }
      plan_quote_work: {
        Args: { p_case: string; p_items: Json }
        Returns: number
      }
      plan_task: { Args: { p_data: Json; p_id: string }; Returns: undefined }
      plan_visit: {
        Args: {
          p_at: string
          p_case: string
          p_confirm?: boolean
          p_kind: string
        }
        Returns: undefined
      }
      profitability_report: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      quality_check: {
        Args: {
          p_case: string
          p_files?: string[]
          p_notes?: string
          p_ok: boolean
          p_rework?: Json
        }
        Returns: string
      }
      quote_finalization: { Args: { p_quote: string }; Returns: Json }
      quote_finalized: {
        Args: { p_actor: string; p_key: string; p_path: string; p_quote: string; p_sha256: string; p_slot: Json }
        Returns: undefined
      }
      save_retention: { Args: { p_basis: string; p_kind: string; p_validated: boolean; p_years: number }; Returns: undefined }
      set_legal_hold: { Args: { p_case: string; p_reason: string }; Returns: undefined }
      quote_action: {
        Args: { p_action: string; p_data: Json; p_id: string }
        Returns: string
      }
      quote_action_base: {
        Args: { p_action: string; p_data: Json; p_id: string }
        Returns: string
      }
      quote_declined: { Args: { p_case: string }; Returns: boolean }
      quote_hold: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["tasks"]["Row"],
            Database["public"]["Tables"]["tasks"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      quote_line_type: { Args: { p_kind: string }; Returns: string }
      quote_state: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["cases"]["Row"],
            Database["public"]["Tables"]["cases"]["ComputedFields"]
          >
        }
        Returns: string
      }
      quote_state_of: { Args: { p_case: string }; Returns: string }
      quote_valid_until: {
        Args: {
          q: Omit<
            Database["public"]["Tables"]["quotes"]["Row"],
            Database["public"]["Tables"]["quotes"]["ComputedFields"]
          >
        }
        Returns: string
      }
      quote_work: { Args: { p_case: string }; Returns: Json }
      ready_email_preview: { Args: { p_case: string }; Returns: Json }
      receive_order_line: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      receive_vehicle: { Args: { p_data: Json }; Returns: string }
      reception_check: { Args: { p_case: string }; Returns: Json }
      reception_gate: { Args: { p_case: string }; Returns: Json }
      reception_ok: { Args: { p_case: string }; Returns: boolean }
      remove_inspection_photo: { Args: { p_photo: string }; Returns: undefined }
      remove_unstarted_task: {
        Args: { p_reason: string; p_task: string }
        Returns: boolean
      }
      rename_staff: {
        Args: { p_name: string; p_user: string }
        Returns: undefined
      }
      reopen_closed_case: { Args: { p_case: string }; Returns: undefined }
      return_order_line: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      revise_inspection: {
        Args: { p_id: string; p_reason: string }
        Returns: string
      }
      role_includes: {
        Args: {
          actual: Database["public"]["Enums"]["app_role"]
          wanted: Database["public"]["Enums"]["app_role"]
        }
        Returns: boolean
      }
      save_absence: { Args: { p_data: Json }; Returns: string }
      save_case_followup: {
        Args: { p_case: string; p_data: Json }
        Returns: undefined
      }
      save_company_settings: { Args: { p_data: Json }; Returns: undefined }
      save_customer: { Args: { p_data: Json; p_id?: string }; Returns: string }
      save_expertise_report: { Args: { p_data: Json }; Returns: string }
      save_fixed_cost: { Args: { p_data: Json; p_id: string }; Returns: string }
      save_inspection: {
        Args: { p_data: Json; p_id: string; p_revision: number }
        Returns: number
      }
      save_inspection_checklist: { Args: { p_items: Json }; Returns: undefined }
      save_invoice_payment: { Args: { p_data: Json }; Returns: string }
      save_labor_cost: { Args: { p_data: Json }; Returns: string }
      save_objective: { Args: { p_data: Json }; Returns: string }
      save_part: { Args: { p_data: Json; p_id: string }; Returns: string }
      save_part_price_rule: { Args: { p_data: Json }; Returns: string }
      save_part_request: { Args: { p_data: Json }; Returns: string }
      save_planning_settings: { Args: { p_data: Json }; Returns: undefined }
      save_service_rate: { Args: { p_data: Json }; Returns: string }
      save_staff_skills: {
        Args: { p_skills: string[]; p_user: string }
        Returns: undefined
      }
      save_supplier: { Args: { p_data: Json; p_id: string }; Returns: string }
      save_task: {
        Args: { p_case: string; p_data: Json; p_id: string }
        Returns: string
      }
      save_task_categories: { Args: { p_items: Json }; Returns: undefined }
      save_vehicle: { Args: { p_data: Json; p_id?: string }; Returns: string }
      search_cases: {
        Args: {
          p_category?: string
          p_date?: string
          p_page?: number
          p_page_size?: number
          p_query?: string
          p_status?: string
          p_technician?: string
        }
        Returns: Json
      }
      send_to_workshop: { Args: { p_case: string }; Returns: undefined }
      set_staff_active: {
        Args: { p_active: boolean; p_user: string }
        Returns: undefined
      }
      set_staff_role: {
        Args: {
          p_role: Database["public"]["Enums"]["app_role"]
          p_user: string
        }
        Returns: undefined
      }
      sign_inspection: {
        Args: {
          p_client: Json
          p_id: string
          p_photos: string[]
          p_revision: number
          p_staff: Json
        }
        Returns: undefined
      }
      staff_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          assignable: boolean
          id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      start_inspection: {
        Args: { p_case: string; p_kind: string }
        Returns: string
      }
      start_refusal: {
        Args: { p_case: string; p_needs_quote: boolean; p_task: string }
        Returns: string
      }
      stop_member_timer: {
        Args: { p_person: string; p_task: string }
        Returns: boolean
      }
      sync_case_quote: { Args: { p_case: string }; Returns: undefined }
      task_action: {
        Args: { p_action: string; p_data?: Json; p_id: string }
        Returns: string
      }
      task_people: { Args: { p_task: string }; Returns: string[] }
      task_timer: {
        Args: { p_action: string; p_id: string }
        Returns: undefined
      }
      took_part: { Args: { p_case: string; p_user: string }; Returns: boolean }
      update_purchase_order: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      waive_reception: {
        Args: { p_case: string; p_reason: string }
        Returns: undefined
      }
      work_done: { Args: { p_case: string }; Returns: boolean }
      workshop_pulse: { Args: Record<PropertyKey, never>; Returns: Json }
    }
    Enums: {
      app_role:
        | "accueil"
        | "technicien"
        | "responsable"
        | "super_admin"
        | "chef_atelier"
        | "carrossier"
        | "peintre"
        | "administratif"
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
      app_role: [
        "accueil",
        "technicien",
        "responsable",
        "super_admin",
        "chef_atelier",
        "carrossier",
        "peintre",
        "administratif",
      ],
    },
  },
} as const
