from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0020_add_applied_price_weighing"),
    ]

    operations = [
        migrations.CreateModel(
            name="ScaleConfiguration",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("transport_mode", models.CharField(
                    choices=[
                        ("tcp_listen", "TCP Server (la bilancia si connette al software)"),
                        ("tcp_connect", "TCP Client (il software si connette alla bilancia)"),
                        ("serial", "Porta seriale"),
                    ],
                    default="tcp_listen",
                    max_length=20,
                )),
                ("scale_host", models.CharField(blank=True, default="", help_text="Indirizzo IP bilancia (modalità TCP Client)", max_length=255)),
                ("scale_port", models.PositiveIntegerField(default=9001)),
                ("listen_host", models.CharField(blank=True, default="0.0.0.0", help_text="Interfaccia di ascolto (modalità TCP Server)", max_length=255)),
                ("serial_port", models.CharField(blank=True, default="", help_text="Porta seriale, es. /dev/ttyUSB0 o COM1", max_length=100)),
                ("baudrate", models.PositiveIntegerField(default=9600)),
                ("parity", models.CharField(blank=True, default="N", help_text="N=None, E=Even, O=Odd", max_length=1)),
                ("data_bits", models.PositiveSmallIntegerField(default=8)),
                ("stop_bits", models.CharField(default="1", help_text="1, 1.5 o 2", max_length=3)),
                ("scale_command", models.CharField(default="RALL", help_text="Comando atteso dalla bilancia: RALL, READ o PID", max_length=10)),
                ("only_stable", models.BooleanField(default=True, help_text="Processa solo frame stabili (stability=ST)")),
                ("duplicate_window_seconds", models.PositiveSmallIntegerField(default=3, help_text="Ignora pesate duplicate entro N secondi")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={"verbose_name": "Scale Configuration", "verbose_name_plural": "Scale Configurations"},
        ),
    ]
