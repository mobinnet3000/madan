from django.apps import AppConfig


def _configure_sqlite_connection(sender, connection, **kwargs):
    if connection.vendor != "sqlite":
        return
    try:
        with connection.cursor() as cursor:
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA temp_store=MEMORY;")
            cursor.execute("PRAGMA cache_size=-16000;")
    except Exception:  # noqa: BLE001
        pass


class MachinesConfig(AppConfig):
    name = "machines"

    def ready(self):
        from django.db.backends.signals import connection_created

        connection_created.connect(_configure_sqlite_connection)
        # Ensure built-in modular tab types are registered at startup
        import machines.tab_modules  # noqa: F401
