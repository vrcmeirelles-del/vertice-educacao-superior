#!/usr/bin/env python3
"""Gerador local de SQL de elegibilidade CPA. Não imprima nem envie o CSV original.
Entrada CSV UTF-8 (matricula,cpf[,course_id]), exclusivamente alunos elegíveis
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
    persons, enrollments, rows = set(), set(), []
    with open(path, newline="", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)
        if not {"matricula", "cpf"}.issubset(set(reader.fieldnames or [])):
            raise ValueError("Cabeçalhos obrigatórios: matricula,cpf.")
        for line, row in enumerate(reader, start=2):
            enrollment = (row.get("matricula") or "").strip().upper()
            entered = (row.get("cpf") or "").strip()
            cpf = re.sub(r"[^0-9]", "", entered)
            if not re.fullmatch(r"[A-Z0-9._/-]{1,60}", enrollment) or not re.fullmatch(r"[0-9.\-]+", entered) or len(cpf) != 11:
                raise ValueError(f"Matrícula/CPF inválidos na linha {line}; corrija na fonte. Não complete zeros por suposição.")
            if cpf == cpf[0] * 11:
                raise ValueError(f"CPF repetitivo inválido na linha {line}.")
            # Algoritmo oficial de dígitos verificadores; rejeita erros de digitação sem exibir CPF.
            for length in (9, 10):
                remainder = (sum(int(cpf[j]) * (length + 1 - j) for j in range(length)) * 10) % 11
                if (0 if remainder == 10 else remainder) != int(cpf[length]):
                    raise ValueError(f"CPF não passa na verificação da linha {line}.")
            person = digest(secret, "cpa-person-v1", campaign, cpf)
            if person in persons or enrollment in enrollments:
                raise ValueError(f"Duplicidade de CPF ou matrícula na linha {line}; concilie antes de exportar.")
            persons.add(person); enrollments.add(enrollment)
            credential = digest(secret, "cpa-credential-v1", campaign, enrollment, cpf)
            course = (row.get("course_id") or "").strip()
            if course:
                try:
                    course_sql = literal(str(uuid.UUID(course))) + "::uuid"
                except ValueError:
                    raise ValueError(f"Identificador de curso inválido na linha {line}.") from None
            else:
                course_sql = "null"
            rows.append(f"({literal(campaign)}::uuid,{literal(credential)},{literal(person)},{course_sql})")
    if len(rows) != expected:
        raise ValueError(f"Contagem divergente. CSV={len(rows)}, total oficial={expected}.")
    # Nunca substitui lista anterior: falha na PK, preservando os controles de consumo.
    print("BEGIN;")
    print("INSERT INTO public.vertice_cpa_student_access_config(campaign_id,institution_id,academic_semester,source_reference,expected_count)")
    print(f"SELECT id,institution_id,{literal(semester)},{literal(source)},{expected} FROM public.vertice_cpa_campaigns WHERE id={literal(campaign)}::uuid AND institution_id={literal(institution)}::uuid AND target_audience='estudante' AND status='rascunho';")
    print("INSERT INTO public.vertice_cpa_student_eligibility(campaign_id,credential_hash,person_hash,course_id) VALUES")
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
        # Mensagens de validação controladas, sem eco de nome, matrícula ou CPF.
        # Exceções de IO podem incluir caminho local; não o expor.
        exc = sys.exc_info()[1]
        print(str(exc) if isinstance(exc, ValueError) else "Não foi possível ler o CSV.", file=sys.stderr)
        sys.exit(1)
