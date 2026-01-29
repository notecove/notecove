real_parent_containing ()
{
    ( while [ "$PWD" != $HOME -a "$PWD" != / ]; do
        if [ -e "$1" ]; then
            echo $PWD/$1;
            break;
        else
            cd ..;
        fi;
    done )
}
dirname=$(basename $(dirname $(real_parent_containing .git)))
pnpm ci-local 2>&1 | tee ../testout.log-${dirname} ; cp ../testout.log-${dirname} ./testout.log
