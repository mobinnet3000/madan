from django.utils import timezone
from rest_framework import serializers
from .models import UserProfile, ActivityLog
from .permissions import PERMISSIONS_CATALOG, ROLE_CHOICES, user_permissions
from .services import parse_device_label
from machines.jalali import to_jalali, to_jalali_full, weekday_fa


class UserProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    first_name = serializers.CharField(source='user.first_name', read_only=True)
    last_name = serializers.CharField(source='user.last_name', read_only=True)
    email = serializers.CharField(source='user.email', read_only=True)
    factory_name = serializers.CharField(source='factory.name', read_only=True)
    is_superuser = serializers.BooleanField(source='user.is_superuser', read_only=True)
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = UserProfile
        fields = [
            'id', 'username', 'first_name', 'last_name', 'email',
            'role', 'factory', 'factory_name', 'phone', 'is_superuser', 'permissions',
        ]

    def get_permissions(self, obj):
        return sorted(user_permissions(obj.user))


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField()


class ManageUserSerializer(serializers.ModelSerializer):
    """خروجی کاربر برای بخش مدیریت کاربران."""
    username = serializers.CharField(source='user.username', read_only=True)
    first_name = serializers.CharField(source='user.first_name')
    last_name = serializers.CharField(source='user.last_name')
    email = serializers.CharField(source='user.email')
    is_active = serializers.BooleanField(source='user.is_active')
    is_superuser = serializers.BooleanField(source='user.is_superuser', read_only=True)
    factory_name = serializers.CharField(source='factory.name', read_only=True)
    permissions_resolved = serializers.SerializerMethodField()

    class Meta:
        model = UserProfile
        fields = [
            'id', 'username', 'first_name', 'last_name', 'email', 'is_active', 'is_superuser',
            'role', 'factory', 'factory_name', 'phone', 'permissions', 'permissions_resolved',
        ]

    def get_permissions_resolved(self, obj):
        return sorted(user_permissions(obj.user))


class RoleMatrixSerializer(serializers.Serializer):
    """ساختار خروجی ماتریس نقش‌ها و دسترسی‌ها."""
    roles = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()

    def get_roles(self, obj):
        return [{'value': v, 'label': l} for v, l in ROLE_CHOICES]

    def get_permissions(self, obj):
        return PERMISSIONS_CATALOG


class ActivityLogSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    full_name = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()
    timestamp_jalali = serializers.SerializerMethodField()
    date_jalali = serializers.SerializerMethodField()
    time_tehran = serializers.SerializerMethodField()
    weekday_fa = serializers.SerializerMethodField()
    device_label = serializers.SerializerMethodField()
    factory_name = serializers.CharField(source='factory.name', read_only=True)

    class Meta:
        model = ActivityLog
        fields = [
            'id', 'username', 'full_name', 'role', 'action', 'model_name',
            'object_repr', 'description', 'factory_name', 'ip',
            'user_agent', 'device_label', 'details',
            'timestamp', 'timestamp_jalali', 'date_jalali', 'time_tehran', 'weekday_fa',
        ]

    def _local_ts(self, obj):
        if obj.timestamp is None:
            return None
        return timezone.localtime(obj.timestamp)

    def get_full_name(self, obj):
        if not obj.user:
            return ''
        return (obj.user.get_full_name() or '').strip()

    def get_role(self, obj):
        if obj.user and hasattr(obj.user, 'profile'):
            return obj.user.profile.role
        return None

    def get_timestamp_jalali(self, obj):
        lt = self._local_ts(obj)
        if lt is None:
            return ''
        return f'{to_jalali_full(lt)} - {weekday_fa(lt)} {lt.strftime("%H:%M:%S")}'

    def get_date_jalali(self, obj):
        lt = self._local_ts(obj)
        return to_jalali(lt) if lt else ''

    def get_time_tehran(self, obj):
        lt = self._local_ts(obj)
        return lt.strftime('%H:%M:%S') if lt else ''

    def get_weekday_fa(self, obj):
        lt = self._local_ts(obj)
        return weekday_fa(lt) if lt else ''

    def get_device_label(self, obj):
        return parse_device_label(obj.user_agent or '')
