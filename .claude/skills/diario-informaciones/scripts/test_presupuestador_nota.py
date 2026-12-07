"""Pruebas del adicional por la nota final de las asambleas (Eddy 02/12/2026).
Ejecutar:  python3 -m pytest .claude/skills/diario-informaciones/scripts/test_presupuestador_nota.py"""
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import presupuestador as p  # noqa: E402

AHORA = datetime(2026, 12, 2, 10, 0)

RJ = """RJ Electrica S.A.

CONVOCATORIA A ASAMBLEA GENERAL ORDINARIA DE ACCIONISTAS
De acuerdo con lo dispuesto en el artículo 15° de los Estatutos Sociales, se convoca a los señores accionistas de la firma RJ ELECTRICA S.A. a la Asamblea Ordinaria a llevarse a cabo el Lunes 14 de diciembre del 2026, a las 08:00  horas en su domicilio ubicado en Ruta Transchaco Km 15.5, para tratar el siguiente:
ORDEN DEL DIA
1. Designación de un Presidente y Secretario de Asamblea.
2. Consideración de la Memoria y Balance General, Estados de Resultados e Informe del Síndico correspondiente al Ejercicio terminado al 31 de diciembre de 2025.
3. Distribución de utilidades y tratamiento de las reservas.
4. Designación de Directores y Síndicos y fijación de retribuciones a Directores Titulares y Síndico titular.
5. Designación de los Accionistas para firmar el acta de asamblea conjuntamente con el Presidente y el Secretario.
Se recuerda a los Señores Accionistas que deben dar cumplimento al Art. 1084 del Código Civil, respecto al depósito de las acciones.

EL DIRECTORIO


DATOS DE LA EMPRESA
RAZON SOCIAL: RJ ELECTRICA S.A.
RUC: 80136993-2
DIRECCION: RUTA TRANSCHACO KM 15.5
Correo: rjelectricasa@gmail"""

NOTA_CONFIPAR = (
    "NOTA: Se recuerda a los señores accionistas lo establecido en el Artículo Vigésimo Tercero de los "
    "Estatutos Sociales, que en caso de no reunirse el quórum legal necesario en la primera convocatoria "
    "(51 % de las acciones con derecho a voto según el Art. Vigésimo Cuarto), la Asamblea se constituirá "
    "válidamente en segunda convocatoria una (1) hora después de la fijada para la primera (es decir, a las "
    "11:00 horas), cualquiera sea el porcentaje de acciones con derecho a voto representadas. Asimismo, "
    "conforme al Artículo Vigésimo Sexto, para asistir y tener derecho a voto, los accionistas deberán "
    "depositar sus acciones o un certificado bancario de depósito en la sede de la sociedad con una "
    "anticipación mínima de tres (3) días hábiles antes de la fecha fijada para la Asamblea. [1]")


def convocatoria(n_temas: int, nota: str, cierre: str = "Firmado") -> str:
    items = "\n".join(f"{i}. Punto número {i} a tratar por la asamblea." for i in range(1, n_temas + 1))
    return ("CONVOCATORIA A ASAMBLEA GENERAL ORDINARIA DE ACCIONISTAS\n"
            "Se convoca a los señores accionistas de CONFIPAR S.A. a la Asamblea General Ordinaria a realizarse "
            "el lunes 21 de diciembre de 2026, a las 10:00 horas, en su sede social sita en Avda. Mcal. López 1234, "
            "Asunción, para tratar el siguiente:\n"
            f"ORDEN DEL DÍA\n{items}\n{nota}\n{cierre}\n")


def pres(texto, dias=5):
    return p.presupuestar(texto, dias=dias, ahora=AHORA)


FIX = Path(__file__).resolve().parent / 'fixtures'


def leer(nombre):
    return (FIX / nombre).read_text(encoding='utf-8')


def test_rj_electrica_nota_corta_ignora_datos_de_la_empresa():
    r = pres(RJ)
    assert r.nota_lineas == 2 and r.nota_adicional == 0
    assert r.total == 150000
    assert not r.nota_verificar


def test_rj_sin_datos_empresa_da_lo_mismo_con_o_sin_bloque():
    sin_bloque = RJ.split("DATOS DE LA EMPRESA")[0]
    assert pres(sin_bloque).nota_lineas == pres(RJ).nota_lineas == 2


def test_confipar_nota_larga_10_lineas():
    assert 8 * 85 < len(NOTA_CONFIPAR) <= 11 * 85
    r = pres(convocatoria(5, NOTA_CONFIPAR))
    assert r.nota_lineas == 10 and r.nota_adicional == 30000
    assert r.total == 180000
    assert ("Nota final: 10 líneas", 30000) in r.lineas_desglose
    assert "Nota final    : 10 líneas" in p.informe(r)


def test_ocho_temas_nota_de_5_lineas():
    nota = "Nota: " + ("x" * 5 + " ") * 67  # ~ 412 caracteres
    nota = nota[:411].rstrip() + "."
    assert 4 * 85 < len(nota) <= 5 * 85
    r = pres(convocatoria(8, nota))
    assert r.nota_lineas == 5 and r.nota_adicional == 10000
    assert r.total == 190000
    assert r.monto_unitario == 190000


def test_nota_despues_de_el_directorio_cuenta_y_firma_no():
    nota_corta = "Nota: se recuerda depositar las acciones con tres días hábiles de anticipación a la asamblea."
    texto = ("CONVOCATORIA A ASAMBLEA GENERAL ORDINARIA\nSe convoca a los accionistas de ABC S.A. a la Asamblea "
             "Ordinaria el lunes 21 de diciembre de 2026 a las 10:00 horas en su sede social, para tratar el siguiente:\n"
             "ORDEN DEL DÍA\n1. Designar dos accionistas.\n2. Balance.\nEL DIRECTORIO\n"
             "Asunción, 1 de diciembre de 2026\n" + nota_corta + "\n")
    nota, ok = p.extraer_nota_asamblea(texto)
    assert nota == nota_corta and ok
    r = pres(texto)
    assert r.nota_lineas == 2 and r.total == 150000


def test_firma_y_lugar_fecha_no_se_cuentan_aunque_haya_nombre_y_cargo():
    texto = convocatoria(3, "Nota: aviso breve.", "EL DIRECTORIO\nAsunción, 1 de diciembre de 2026\nJuan Pérez\nPresidente")
    nota, _ = p.extraer_nota_asamblea(texto)
    assert nota == "Nota: aviso breve."


def test_escalones_y_extrapolacion():
    tar = p.cargar_json("tarifas.json")
    esperado = {1: 0, 3: 0, 4: 10000, 5: 10000, 6: 20000, 8: 20000, 9: 30000, 11: 30000,
                12: 40000, 14: 40000, 15: 50000, 17: 50000, 18: 60000}
    for n, v in esperado.items():
        assert p.adicional_nota(n, tar) == v, n


def test_nota_de_mas_de_14_lineas_advierte():
    r = pres(convocatoria(5, "Nota: " + "palabra " * 200))
    assert r.nota_lineas > 14 and r.nota_verificar and r.advertencias


def test_limite_incierto_levanta_advertencia():
    texto = convocatoria(5, "Texto suelto sin marcador que sigue al último punto y se extiende "
                            "bastante para pasar de las tres líneas habituales de una nota " * 2, "")
    r = pres(texto)
    assert r.nota_lineas and r.nota_verificar


def test_sin_nota_no_cobra_adicional():
    r = pres(convocatoria(5, "", "EL DIRECTORIO"))
    assert r.nota_lineas is None and r.total == 150000 and not r.nota_verificar


# --- temas sin numerar (Word pierde la numeración automática) ---------------

def test_rj_crudo_sin_numerar_5_temas_nota_2_lineas():
    texto = leer("rj_electrica.txt")
    assert p.contar_temas(texto) == [5]
    r = p.presupuestar(texto, dias=5, ahora=AHORA)
    assert r.nota_lineas == 2 and r.total == 150000


def test_grau_crudo_5_temas_sin_nota_pie_no_cuenta():
    texto = leer("grau.txt")
    assert p.contar_temas(texto) == [5]
    r = p.presupuestar(texto, dias=5, ahora=AHORA)
    assert r.nota_lineas is None and r.total == 150000
    assert not r.nota_verificar


def test_temas_sin_numerar_dudosos_advierte():
    texto = convocatoria(0, "").replace("ORDEN DEL DÍA\n", "ORDEN DEL DÍA\n" + "Tema suelto.\n" * 16)
    assert p.agenda_dudosa(texto)
    assert "temas sin numerar: verificar a mano" in pres(texto).advertencias


# --- regresión: "tres (3) días hábiles" de la nota NO son días de publicación --------

def test_confipar_dias_hábiles_de_la_nota_no_son_dias_de_publicacion():
    texto = convocatoria(5, NOTA_CONFIPAR)
    assert p.dias_pedidos(p.normalizar(NOTA_CONFIPAR)) is None
    r = p.presupuestar(texto, ahora=AHORA)  # sin forzar dias
    assert r.dias == 5 and r.nota_lineas == 10 and r.total == 180000


def test_dias_pedidos_sigue_leyendo_pedido_real():
    assert p.dias_pedidos("publicar por 3 dias") == 3
    assert p.dias_pedidos("tres (3) dias habiles antes") is None


def test_yvytu_like_sin_numerar_nota_tras_directorio_y_dias_habiles():
    texto = leer("yvytu_like_nota_tras_directorio.txt")
    assert p.contar_temas(texto) == [4]
    r = p.presupuestar(texto, ahora=AHORA)
    assert r.dias == 5 and r.nota_lineas == 4 and r.nota_adicional == 10000 and r.total == 160000


# --- regresión 02/12/2026: RIO DE ARENA y DISTRIBUIDORA LA POLICLINICA / POLIMED --------

def test_rio_de_arena_una_sola_asamblea_numeracion_con_guion():
    texto = leer("rio_de_arena_numeracion_guion.txt")
    assert p.contar_asambleas(texto) == 1          # 'orden del día' en la introducción no es otra convocatoria
    assert p.contar_temas(texto) == [3]
    r = p.presupuestar(texto, ahora=AHORA)
    assert r.dias == 5 and r.total == 150000 and r.nota_lineas is None
    assert len(r.lineas_desglose) == 1 and r.fecha_asamblea == "2026-12-14"
    assert not r.advertencias   # el 'RUC:' del encabezado no es el pie de datos del cliente


def test_segunda_convocatoria_solo_si_el_aviso_es_la_segunda():
    for nombre in ("dlpsa_segunda_convocatoria_futura.txt", "polimed_segunda_convocatoria_futura.txt"):
        texto = leer(nombre)
        assert not p.es_segunda_convocatoria(texto, p.normalizar(texto))
        r = p.presupuestar(texto, ahora=AHORA)
        assert r.dias == 5 and r.nota_lineas == 4 and r.nota_adicional == 10000 and r.total == 160000
        assert not r.advertencias   # 'El Directorio comunica…' se reconoce como nota; lugar/fecha+firma no cuentan
    for t in ("SEGUNDA CONVOCATORIA\nASAMBLEA GENERAL ORDINARIA",
              "En segunda convocatoria se convoca a los accionistas",
              "Por no haberse reunido el quórum en la primera convocatoria"):
        assert p.es_segunda_convocatoria(t, p.normalizar(t))


def test_lugar_fecha_con_dias_del_mes_y_firma_en_la_misma_linea_no_cuenta():
    assert p.es_pie_no_cobrable("Asunción, 02 días del mes de diciembre de 2026\t\t\t      El Directorio")
    assert not p.es_pie_no_cobrable("El Directorio comunica que la asamblea se realizará en el local.")
