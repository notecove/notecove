/**
 * Task Breadcrumb Component
 *
 * Displays the folder path for a task: SD Name / Folder / Path
 * Similar to NoteBreadcrumb but without title or action buttons.
 */

import React, { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { Home as HomeIcon, ChevronRight as ChevronRightIcon } from '@mui/icons-material';
import { IS_MINIMAL_WINDOW } from '../../hooks/useWindowMode';

interface TaskBreadcrumbProps {
  sdId: string | undefined;
  folderId: string | null;
}

interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
}

export const TaskBreadcrumb: React.FC<TaskBreadcrumbProps> = ({ sdId, folderId }) => {
  const [sdName, setSdName] = useState<string>('');
  const [folderPath, setFolderPath] = useState<{ name: string; id: string }[]>([]);

  // Fetch SD name
  useEffect(() => {
    if (!sdId) {
      setSdName('');
      return;
    }

    void (async () => {
      try {
        const allSds = await window.electronAPI.sd.list();
        const sd = allSds.find((s) => s.id === sdId);
        setSdName(sd?.name || '');
      } catch (err) {
        console.error('[TaskBreadcrumb] Failed to fetch SD name:', err);
        setSdName('');
      }
    })();
  }, [sdId]);

  // Build folder path
  useEffect(() => {
    if (!folderId || !sdId) {
      setFolderPath([]);
      return;
    }

    void (async () => {
      try {
        const folders = await window.electronAPI.folder.list(sdId);

        const path: { name: string; id: string }[] = [];
        let currentId: string | null = folderId;

        while (currentId) {
          const folder = folders.find((f: FolderInfo) => f.id === currentId);
          if (!folder) break;

          path.unshift({ name: folder.name, id: folder.id });
          currentId = folder.parentId;
        }

        setFolderPath(path);
      } catch (err) {
        console.error('[TaskBreadcrumb] Failed to build folder path:', err);
        setFolderPath([]);
      }
    })();
  }, [folderId, sdId]);

  if (!sdId) {
    return null;
  }

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        px: 2,
        py: 1,
        borderBottom: 1,
        borderColor: 'divider',
        backgroundColor: 'background.paper',
        minHeight: 40,
        flexShrink: 0,
      }}
    >
      {/* SD Name */}
      {sdName && (
        <>
          <HomeIcon sx={{ fontSize: 16, mr: 0.5, color: 'text.secondary' }} />
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              fontSize: '0.813rem',
              whiteSpace: 'nowrap',
            }}
          >
            {sdName}
          </Typography>
        </>
      )}

      {/* Folder Path */}
      {folderPath.map((folder) => (
        <React.Fragment key={folder.id}>
          <ChevronRightIcon sx={{ fontSize: 16, mx: 0.5, color: 'text.disabled' }} />
          <Typography
            variant="body2"
            onClick={
              IS_MINIMAL_WINDOW
                ? undefined
                : () => {
                    void window.electronAPI.folder.emitSelected(folder.id);
                  }
            }
            sx={{
              color: 'text.secondary',
              fontSize: '0.813rem',
              whiteSpace: 'nowrap',
              ...(IS_MINIMAL_WINDOW
                ? {}
                : { cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }),
            }}
          >
            {folder.name}
          </Typography>
        </React.Fragment>
      ))}
    </Box>
  );
};
