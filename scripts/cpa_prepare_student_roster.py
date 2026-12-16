#!/usr/bin/env python3
"""Gerador local de SQL de elegibilidade CPA. Não imprima nem envie o CSV original.
Entrada CSV UTF-8 (matricula,curso[,course_id]), exclusivamente matrículas elegíveis
selecionados da fonte oficial e conferidos pela Secretaria. O resultado contém
HMACs e permanece restrito ao operador; não subir ao Git nem publicar.
"""
import argparse
import csv
import hashlib
import hmac
import os
import re
import sys
import uuid
import unicodedata


def digest(secret, *parts):
    return hmac.new(secret.encode(), "\n".join(parts).encode(), hashlib.sha256).hexdigest()


def literal(value):
    return "'" + value.replace("'", "''") + "'"


def generate(path, campaign, institution, semester, source, expected, secret):
    if not re.fullmatch(r"[a-f0-9]{64}", secret):
        raise ValueError("Defina CPA_ROSTER_SECRET (64 caracteres hexadecimais).")
    if not re.fullmatch(r"[0-9]{4}/[12]", semester) or expected <= 0 or not source.strip():
        raise ValueError("Parâmetros de fonte/semestre/quantidade inválidos.")
    if not re.fullmatch(r"[A-Za-z0-9 /_.:-]{1,120}", source):
        raise ValueError("Use referência administrativa sem nomes ou dados pessoais.")
    enrollments, rows = set(), []
    with open(path, newline="", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)
        # Aceita cabeçalhos da Secretaria, sem ler nem usar outras colunas.
        def header_key(value):
            return "".join(ch for ch in unicodedata.normalize("NFD",value.strip().lower())
                           if not unicodedata.combining(ch))
        fields = {header_key(value): value for value in (reader.fieldnames or [])}
        if not {"matricula", "curso"}.issubset(fields):
            raise ValueError("Cabeçalhos obrigatórios: matrícula, curso.")
        for line, row in enumerate(reader,start=2):
            enrollment = (row.get(fields["matricula"]) or "").strip().upper()
            label = unicodedata.normalize("NFC",(row.get(fields["curso"]) or "").strip()).upper()
            if not re.fullmatch(r"[A-Z0-9._/-]{1,60}",enrollment):
                raise ValueError(f"Matrícula inválida na linha {line}; preserve zeros iniciais.")
            if not label or len(label)>120 or any(unicodedata.category(ch)=="Cc" for ch in label):
                raise ValueError(f"Curso inválido na linha {line}.")
            if enrollment in enrollments:
                raise ValueError(f"Duplicidade de matrícula na linha {line}; concilie antes de exportar.")
            enrollments.add(enrollment)
            enrollment_hash = digest(secret,"cpa-enrollment-v2",campaign,enrollment)
            credential = digest(secret,"cpa-enrollment-course-v2",campaign,enrollment,label)
            course = (row.get(fields.get("course_id","")) or "").strip()
            if course:
                try:
                    course_sql = literal(str(uuid.UUID(course))) + "::uuid"
                except ValueError:
                    raise ValueError(f"Identificador de curso inválido na linha {line}.") from None
            else:
                course_sql = "null"
            rows.append(f"({literal(campaign)}::uuid,{literal(credential)},{literal(enrollment_hash)},{literal(label)},{course_sql})")
    if len(rows) != expected:
        raise ValueError(f"Contagem divergente. CSV={len(rows)}, total oficial={expected}.")
    # Nunca substitui lista anterior: falha na PK, preservando os controles de consumo.
    print("BEGIN;")
    print("INSERT INTO public.vertice_cpa_student_access_config(campaign_id,institution_id,academic_semester,source_reference,expected_count)")
    print(f"SELECT id,institution_id,{literal(semester)},{literal(source)},{expected} FROM public.vertice_cpa_campaigns WHERE id={literal(campaign)}::uuid AND institution_id={literal(institution)}::uuid AND target_audience='estudante' AND status='rascunho';")
    print("INSERT INTO public.vertice_cpa_student_eligibility(campaign_id,credential_hash,enrollment_hash,course_label,course_id) VALUES")
    print(",\n".join(rows) + ";")
    print("COMMIT;")
    # A configuração fica desabilitada até revisão independente e aprovação explícita.
    print(f"Importação preparada: {len(rows)} elegíveis; campanha permanece desabilitada.", file=sys.stderr)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("csv")
    cli.add_argument("--campaign", required=True, type=lambda v: str(uuid.UUID(v)))
    cli.add_argument("--institution", required=True, type=lambda v: str(uuid.UUID(v)))
    cli.add_argument("--semester", required=True)
    cli.add_argument("--source", required=True)
    cli.add_argument("--expected", required=True, type=int)
    args = cli.parse_args()
    try:
        generate(args.csv, args.campaign, args.institution, args.semester, args.source, args.expected, os.environ.get("CPA_ROSTER_SECRET", ""))
    except (ValueError, OSError, csv.Error):
        # Mensagens de validação controladas, sem eco de nome ou matrícula.
        # Exceções de IO podem incluir caminho local; não o expor.
        exc = sys.exc_info()[1]
        print(str(exc) if isinstance(exc, ValueError) else "Não foi possível ler o CSV.", file=sys.stderr)
        sys.exit(1)
